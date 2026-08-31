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
import { continuityEvaluationReportSchema } from '@narrativeos/contracts';
import Database from 'better-sqlite3';
import { afterEach, describe, expect, it } from 'vitest';

import { createDirectingKnowledgeLibraryService } from '../../library';
import { createWorkspaceProjectService } from '../../workspace-project';
import {
  dropScreenplayAgentSchema,
  dropShotContractsSchema,
  dropStoryboardPanelsSchema,
  dropStoryboardReleaseSchema,
} from '../../../test-support/legacy-project-schema';
import { ShotContractsService } from './application/shot-contracts-service';
import { SqliteSceneShotAgentRepository } from './agent/sqlite-scene-shot-agent-repository';
import { SqliteStoryboardPanelAgentRepository } from './agent/sqlite-storyboard-panel-agent-repository';
import { StoryboardPanelsService } from './application/storyboard-panels-service';
import { StoryboardReleaseService } from './application/storyboard-release-service';
import { draftFromPlan } from './domain/shot-contracts';
import { buildIntentionalDeviation } from './domain/storyboard-release';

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

  it('atomically adopts a naturally requested full-scene Shot candidate', async () => {
    const fixture = await createFixture();
    const service = createService(fixture);
    const scope = await fixture.projects.resolveProjectScope(fixture.projectId);
    const agent = SqliteSceneShotAgentRepository.open(scope);
    const runId = randomUUID();
    const instruction = '第一集第一场别切太碎，先用一个长镜头跟着他进档案室。';
    expect(instruction).not.toMatch(/workflow|必须调用|JSON|UUID|工具/iu);
    const contextJson = JSON.stringify({ scene: '第一集第一场' });
    agent.prepareRun({
      agentPresetVersionId: 'nos.agent.scene-shot-designer:v1',
      baseShotSequenceVersionId: null,
      contextHash: 'a'.repeat(64),
      contextJson,
      contextSnapshotId: randomUUID(),
      createdAt: new Date().toISOString(),
      credentialRef: null,
      dataOutboundApproved: false,
      idempotencyKey: randomUUID(),
      intentHash: 'b'.repeat(64),
      modelId: 'local-shot-designer',
      outputContractVersionId: 'nos.output.scene-shot-candidate:v1',
      promptHash: 'c'.repeat(64),
      promptTemplateVersionId: 'nos.prompt.scene-shot-designer:v1',
      providerBaseUrl: 'http://127.0.0.1:11434/v1',
      providerId: 'loopback_openai',
      runId,
      scriptSceneId: fixture.ids.scene,
      scriptSceneVersion: 1,
      systemPrompt: '形成可供创作者审阅的场景镜头候选。',
      toolPolicyVersionId: 'nos.tool-policy.scene-shot-designer:v1',
      upstream: fixture.shotUpstream,
      userPrompt: instruction,
    });
    const attemptId = randomUUID();
    agent.startAttempt(attemptId, runId, 'nos.runtime.dsh-subagent:v1', new Date().toISOString());
    const candidateId = randomUUID();
    const draft = createDraft(fixture, randomUUID());
    agent.completeRun({
      attemptId,
      auditId: randomUUID(),
      candidateId,
      completedAt: new Date().toISOString(),
      content: {
        openQuestions: [],
        sequence: [
          {
            shotId: draft.shotId,
            targetDurationFrames: draft.timing.targetDurationFrames,
            transitionIn: draft.editorial.transitionIn,
            transitionOut: draft.editorial.transitionOut,
          },
        ],
        shots: [draft],
        summary: '以一个连续镜头完成入场、空间建立和信息确认。',
      },
      eventId: randomUUID(),
      runId,
    });
    const candidate = agent.getCandidate(candidateId);
    await agent.close();

    const idempotencyKey = randomUUID();
    const [adopted, replay] = await Promise.all([
      service.adoptSceneShotCandidate({ candidate, idempotencyKey, projectId: fixture.projectId }),
      service.adoptSceneShotCandidate({ candidate, idempotencyKey, projectId: fixture.projectId }),
    ]);
    expect(replay).toEqual(adopted);
    expect(adopted.plans).toHaveLength(1);
    expect(adopted.sequence).toMatchObject({ version: 1 });

    const workspace = await service.getWorkspace({
      projectId: fixture.projectId,
      scriptSceneId: fixture.ids.scene,
    });
    expect(workspace.currentSequence?.shotSequenceVersionId).toBe(
      adopted.sequence.shotSequenceVersionId,
    );
    const database = new Database(fixture.databasePath, { readonly: true });
    try {
      expect(count(database, 'production_shot_plan_versions')).toBe(1);
      expect(count(database, 'production_shot_sequence_versions')).toBe(1);
      expect(count(database, 'production_scene_shot_agent_adoptions')).toBe(1);
      expect(count(database, 'production_scene_shot_agent_adoption_plans')).toBe(1);
      expect(count(database, 'production_scene_shot_agent_review_commands')).toBe(1);
      expect(count(database, 'production_scene_shot_agent_audit_log')).toBe(2);
      expect(database.pragma('foreign_key_check')).toEqual([]);
    } finally {
      database.close();
    }
    await fixture.library.close();
    await fixture.projects.close();
  });

  it('atomically adopts a compact Shot revision while preserving stable identities', async () => {
    const fixture = await createFixture();
    const service = createService(fixture);
    const originalPlan = await service.createPlan({
      draft: createDraft(fixture, fixture.ids.shotA),
      idempotencyKey: randomUUID(),
      projectId: fixture.projectId,
      reason: '建立待修改镜头。',
    });
    const untouchedPlan = await service.createPlan({
      draft: createDraft(fixture, fixture.ids.shotB),
      idempotencyKey: randomUUID(),
      projectId: fixture.projectId,
      reason: '建立不改动镜头。',
    });
    const originalSequence = await service.createSequence({
      draft: {
        expectedCurrentVersionId: null,
        items: [originalPlan, untouchedPlan].map((plan) => ({
          existingSequenceItemId: null,
          shotPlanVersionId: plan.shotPlanVersionId,
          targetDurationFrames: plan.timing.targetDurationFrames,
          transitionIn: 'cut',
          transitionOut: 'cut',
        })),
        scriptSceneRef: originalPlan.scriptSceneRef,
        shotSequenceId: fixture.ids.sequence,
      },
      idempotencyKey: randomUUID(),
      projectId: fixture.projectId,
      reason: '建立待修改序列。',
    });
    const revisedDraft = draftFromPlan(originalPlan, {
      baseSequenceVersionId: originalSequence.shotSequenceVersionId,
      continuityIntents: [
        ...originalPlan.continuityIntents,
        {
          dimension: 'lighting',
          entryState: '走廊冷光留在人物右后侧。',
          exitState: '室内顶灯成为主光，冷光只留轮廓。',
          note: 'AI 增量补齐灯光连续性。',
          transition: 'must_change',
        },
      ],
      timing: {
        ...originalPlan.timing,
        maximumDurationFrames: 180,
        targetDurationFrames: 150,
      },
    });
    const scope = await fixture.projects.resolveProjectScope(fixture.projectId);
    const agent = SqliteSceneShotAgentRepository.open(scope);
    const runId = randomUUID();
    agent.prepareRun({
      agentPresetVersionId: 'nos.agent.scene-shot-designer:v1',
      baseShotSequenceVersionId: originalSequence.shotSequenceVersionId,
      contextHash: 'a'.repeat(64),
      contextJson: JSON.stringify({ currentShots: [{ index: 0 }] }),
      contextSnapshotId: randomUUID(),
      createdAt: new Date().toISOString(),
      credentialRef: null,
      dataOutboundApproved: false,
      idempotencyKey: randomUUID(),
      intentHash: 'b'.repeat(64),
      modelId: 'local-shot-designer',
      outputContractVersionId: 'nos.output.scene-shot-candidate:v1',
      promptHash: 'c'.repeat(64),
      promptTemplateVersionId: 'nos.prompt.scene-shot-designer:v1',
      providerBaseUrl: 'http://127.0.0.1:11434/v1',
      providerId: 'loopback_openai',
      runId,
      scriptSceneId: fixture.ids.scene,
      scriptSceneVersion: 1,
      systemPrompt: '只提交现有镜头的增量修改。',
      toolPolicyVersionId: 'nos.tool-policy.scene-shot-designer:v1',
      upstream: fixture.shotUpstream,
      userPrompt: '把镜头调整为五秒并补齐灯光连续性。',
    });
    const attemptId = randomUUID();
    agent.startAttempt(attemptId, runId, 'nos.runtime.dsh-subagent:v1', new Date().toISOString());
    const candidateId = randomUUID();
    agent.completeRun({
      attemptId,
      auditId: randomUUID(),
      candidateId,
      completedAt: new Date().toISOString(),
      content: {
        openQuestions: [],
        sequence: [
          {
            shotId: originalPlan.shotId,
            targetDurationFrames: 150,
            transitionIn: 'cut',
            transitionOut: 'cut',
          },
          {
            shotId: untouchedPlan.shotId,
            targetDurationFrames: untouchedPlan.timing.targetDurationFrames,
            transitionIn: 'cut',
            transitionOut: 'cut',
          },
        ],
        shots: [revisedDraft],
        summary: '只调整时长与灯光连续性。',
      },
      eventId: randomUUID(),
      runId,
    });
    const candidate = agent.getCandidate(candidateId);
    await agent.close();

    const adopted = await service.adoptSceneShotCandidate({
      candidate,
      idempotencyKey: randomUUID(),
      projectId: fixture.projectId,
    });

    expect(adopted.plans).toHaveLength(1);
    expect(adopted.plans[0]).toMatchObject({
      parentVersionId: originalPlan.shotPlanVersionId,
      shotId: originalPlan.shotId,
      version: 2,
    });
    expect(adopted.sequence).toMatchObject({
      parentVersionId: originalSequence.shotSequenceVersionId,
      totalDurationFrames: 150 + untouchedPlan.timing.targetDurationFrames,
      version: 2,
    });
    expect(adopted.sequence.items.map((item) => item.sequenceItemId)).toEqual(
      originalSequence.items.map((item) => item.sequenceItemId),
    );
    expect(adopted.sequence.items[1]?.shotPlanVersionId).toBe(untouchedPlan.shotPlanVersionId);
    const database = new Database(fixture.databasePath, { readonly: true });
    try {
      expect(count(database, 'production_shot_plan_versions')).toBe(3);
      expect(count(database, 'production_shot_sequence_versions')).toBe(2);
      expect(database.pragma('foreign_key_check')).toEqual([]);
    } finally {
      database.close();
    }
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
      dropScreenplayAgentSchema(database);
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

describe('Production Storyboard Panel and Timing', () => {
  it('persists recoverable Draft revisions and atomically submits immutable Panel/Timing versions', async () => {
    const fixture = await createFixture();
    const shots = createService(fixture);
    const { planA, planB, sequence } = await createShotSequenceFixture(fixture, shots);
    const service = createStoryboardService(fixture, shots);
    const createIntent = {
      idempotencyKey: randomUUID(),
      projectId: fixture.projectId,
      reason: '建立手工分镜草稿。',
      scriptSceneId: fixture.ids.scene,
    };
    const created = await service.createDraft(createIntent);
    await expect(service.createDraft(createIntent)).resolves.toEqual(created);
    expect(created).toMatchObject({ draftRevision: 0, state: 'open' });
    expect(created.currentCheckpoint.content.timingItems).toHaveLength(2);

    const startPanel = required(
      created.currentCheckpoint.content.panels.find(
        (panel) => panel.shotPlanVersionId === planA.shotPlanVersionId,
      ),
    );
    const endPanel = {
      ...startPanel,
      actionState: '人物确认线索后抬头，动作完成。',
      caption: '动作结束与反应。',
      kind: 'end' as const,
      panelId: randomUUID(),
      relativeFrame: 71,
    };
    const content = {
      panels: [...created.currentCheckpoint.content.panels, endPanel],
      timingItems: created.currentCheckpoint.content.timingItems.map((item) =>
        item.shotPlanVersionId === planA.shotPlanVersionId
          ? { ...item, panelIds: [...item.panelIds, endPanel.panelId] }
          : item,
      ),
    };
    const saved = await service.saveDraft({
      content,
      draftSessionId: created.draftSessionId,
      expectedRevision: 0,
      idempotencyKey: randomUUID(),
      projectId: fixture.projectId,
    });
    expect(saved).toMatchObject({ draftRevision: 1, state: 'open' });
    await expect(
      service.saveDraft({
        content: {
          ...content,
          panels: content.panels.map((panel) => ({ ...panel, caption: '冲突' })),
        },
        draftSessionId: created.draftSessionId,
        expectedRevision: 0,
        idempotencyKey: randomUUID(),
        projectId: fixture.projectId,
      }),
    ).rejects.toMatchObject({ code: 'CONFLICT' });

    const submitted = await service.submitDraft({
      draftSessionId: created.draftSessionId,
      expectedRevision: 1,
      idempotencyKey: randomUUID(),
      projectId: fixture.projectId,
      reason: '提交首版手工分镜与节奏。',
    });
    expect(submitted.draft.state).toBe('submitted');
    expect(submitted.panelVersions).toHaveLength(3);
    expect(submitted.timingPlanVersion).toMatchObject({
      shotSequenceVersionId: sequence.shotSequenceVersionId,
      totalDurationFrames: planA.timing.targetDurationFrames + planB.timing.targetDurationFrames,
      version: 1,
    });
    expect(submitted.timingPlanVersion.items.map((item) => item.recordStartFrame)).toEqual([0, 72]);

    const workspace = await service.getWorkspace({
      projectId: fixture.projectId,
      scriptSceneId: fixture.ids.scene,
    });
    expect(workspace).toMatchObject({
      currentDraft: null,
      currentTimingPlan: {
        timingPlanVersionId: submitted.timingPlanVersion.timingPlanVersionId,
      },
      issues: [],
      state: 'ready',
    });
    expect(workspace.checkpoints.map((checkpoint) => checkpoint.draftRevision).sort()).toEqual([
      0, 1,
    ]);

    const revisionDraft = await service.createDraft({
      idempotencyKey: randomUUID(),
      projectId: fixture.projectId,
      reason: '从当前正式分镜继续调整节奏。',
      scriptSceneId: fixture.ids.scene,
    });
    expect(
      revisionDraft.currentCheckpoint.content.panels.map((panel) => panel.panelId).sort(),
    ).toEqual(submitted.panelVersions.map((panel) => panel.panelId).sort());
    expect(
      revisionDraft.currentCheckpoint.content.panels.every(
        (panel) => panel.expectedCurrentVersionId !== null,
      ),
    ).toBe(true);
    const retimed = await service.saveDraft({
      content: {
        ...revisionDraft.currentCheckpoint.content,
        timingItems: revisionDraft.currentCheckpoint.content.timingItems.map((item, index) =>
          index === 0 ? { ...item, durationFrames: 73 } : item,
        ),
      },
      draftSessionId: revisionDraft.draftSessionId,
      expectedRevision: 0,
      idempotencyKey: randomUUID(),
      projectId: fixture.projectId,
    });
    const revision = await service.submitDraft({
      draftSessionId: retimed.draftSessionId,
      expectedRevision: 1,
      idempotencyKey: randomUUID(),
      projectId: fixture.projectId,
      reason: '提交第二版分镜节奏。',
    });
    expect(revision.timingPlanVersion).toMatchObject({
      parentVersionId: submitted.timingPlanVersion.timingPlanVersionId,
      version: 2,
    });
    expect(revision.panelVersions.map((panel) => panel.panelVersionId).sort()).toEqual(
      submitted.panelVersions.map((panel) => panel.panelVersionId).sort(),
    );

    const database = new Database(fixture.databasePath, { readonly: true });
    try {
      expect(count(database, 'production_storyboard_draft_checkpoints')).toBe(4);
      expect(count(database, 'production_storyboard_panel_versions')).toBe(3);
      expect(count(database, 'production_storyboard_timing_plan_versions')).toBe(2);
      expect(count(database, 'production_storyboard_commands')).toBe(6);
      expect(count(database, 'production_storyboard_audit_log')).toBe(6);
      expect(count(database, 'production_storyboard_outbox')).toBe(6);
      expect(database.pragma('foreign_key_check')).toEqual([]);
    } finally {
      database.close();
    }
    await fixture.library.close();
    await fixture.projects.close();
  });

  it('exposes only Panels referenced by the current formal Timing version', async () => {
    const fixture = await createFixture();
    const shots = createService(fixture);
    await createShotSequenceFixture(fixture, shots);
    const service = createStoryboardService(fixture, shots);
    const firstDraft = await service.createDraft({
      idempotencyKey: randomUUID(),
      projectId: fixture.projectId,
      reason: '建立第一版正式分镜板。',
      scriptSceneId: fixture.ids.scene,
    });
    const first = await service.submitDraft({
      draftSessionId: firstDraft.draftSessionId,
      expectedRevision: 0,
      idempotencyKey: randomUUID(),
      projectId: fixture.projectId,
      reason: '提交第一版正式分镜板。',
    });
    const replacementDraft = await service.createDraft({
      idempotencyKey: randomUUID(),
      projectId: fixture.projectId,
      reason: '用全新关键帧重建正式分镜板。',
      scriptSceneId: fixture.ids.scene,
    });
    const replacementPanelIds = new Map(
      replacementDraft.currentCheckpoint.content.panels.map((panel) => [
        panel.panelId,
        randomUUID(),
      ]),
    );
    const replacementContent = {
      panels: replacementDraft.currentCheckpoint.content.panels.map((panel) => ({
        ...panel,
        caption: `${panel.caption}（重建）`,
        expectedCurrentVersionId: null,
        panelId: required(replacementPanelIds.get(panel.panelId)),
      })),
      timingItems: replacementDraft.currentCheckpoint.content.timingItems.map((item) => ({
        ...item,
        panelIds: item.panelIds.map((panelId) => required(replacementPanelIds.get(panelId))),
      })),
    };
    const saved = await service.saveDraft({
      content: replacementContent,
      draftSessionId: replacementDraft.draftSessionId,
      expectedRevision: 0,
      idempotencyKey: randomUUID(),
      projectId: fixture.projectId,
    });
    const replacement = await service.submitDraft({
      draftSessionId: saved.draftSessionId,
      expectedRevision: 1,
      idempotencyKey: randomUUID(),
      projectId: fixture.projectId,
      reason: '提交重建后的正式分镜板。',
    });

    const context = await service.getStoryboardPanelAgentContext(
      fixture.projectId,
      fixture.ids.scene,
    );
    expect(context.currentPanels.map((panel) => panel.panelId).sort()).toEqual(
      replacement.panelVersions.map((panel) => panel.panelId).sort(),
    );
    expect(context.currentPanels.map((panel) => panel.panelId)).not.toEqual(
      expect.arrayContaining(first.panelVersions.map((panel) => panel.panelId)),
    );

    const database = new Database(fixture.databasePath, { readonly: true });
    try {
      expect(count(database, 'production_storyboard_panel_versions')).toBe(4);
      expect(count(database, 'production_storyboard_timing_plan_versions')).toBe(2);
      expect(database.pragma('foreign_key_check')).toEqual([]);
    } finally {
      database.close();
    }
    await fixture.library.close();
    await fixture.projects.close();
  });

  it('atomically adopts a naturally requested Storyboard Panel candidate and replays it', async () => {
    const fixture = await createFixture();
    const shots = createService(fixture);
    const { planA, planB, sequence } = await createShotSequenceFixture(fixture, shots);
    const service = createStoryboardService(fixture, shots);
    const draft = await service.createDraft({
      idempotencyKey: randomUUID(),
      projectId: fixture.projectId,
      reason: '先看看第一场的关键画面怎么排。',
      scriptSceneId: fixture.ids.scene,
    });
    const creatorRequest = '第一场给我画一版分镜草图，人物发现线索时多留一个反应画面。';
    expect(creatorRequest).not.toMatch(/workflow|必须调用|JSON|UUID|工具/iu);
    const scope = await fixture.projects.resolveProjectScope(fixture.projectId);
    const agent = SqliteStoryboardPanelAgentRepository.open(scope);
    const runId = randomUUID();
    const attemptId = randomUUID();
    const candidateId = randomUUID();
    agent.prepareRun({
      agentPresetVersionId: 'nos.agent.storyboard-panel-designer:v1',
      contextHash: 'a'.repeat(64),
      contextJson: JSON.stringify({ creatorRequest }),
      contextSnapshotId: randomUUID(),
      createdAt: new Date().toISOString(),
      credentialRef: null,
      dataOutboundApproved: false,
      idempotencyKey: randomUUID(),
      intentHash: 'b'.repeat(64),
      modelId: 'local-panel-designer',
      outputContractVersionId: 'nos.output.storyboard-panel-candidate:v1',
      promptHash: 'c'.repeat(64),
      promptTemplateVersionId: 'nos.prompt.storyboard-panel-designer:v1',
      providerBaseUrl: 'http://127.0.0.1:11434/v1',
      providerId: 'loopback_openai',
      runId,
      scriptSceneId: fixture.ids.scene,
      scriptSceneVersion: 1,
      systemPrompt: '把已确认的镜头整理成可审阅的分镜板候选。',
      toolPolicyVersionId: 'nos.tool-policy.storyboard-panel-designer:v1',
      upstream: {
        baseTimingPlanVersionId: null,
        shotPlanVersionIds: [planA.shotPlanVersionId, planB.shotPlanVersionId],
        shotSequenceVersionId: sequence.shotSequenceVersionId,
        shotUpstream: fixture.shotUpstream,
      },
      userPrompt: creatorRequest,
    });
    agent.startAttempt(attemptId, runId, 'nos.runtime.dsh-subagent:v1', new Date().toISOString());
    agent.completeRun({
      attemptId,
      auditId: randomUUID(),
      candidateId,
      completedAt: new Date().toISOString(),
      eventId: randomUUID(),
      proposal: {
        content: {
          ...draft.currentCheckpoint.content,
          panels: draft.currentCheckpoint.content.panels.map((panel, index) => ({
            ...panel,
            actionState:
              index === 0
                ? '顾鸣推门后停住，目光落在被翻动的档案上。'
                : '沈叔察觉顾鸣停步，抬眼观察他的反应。',
            caption: index === 0 ? '发现档案异样。' : '沈叔捕捉到顾鸣的迟疑。',
          })),
        },
        openQuestions: ['发现线索后要不要让环境声短暂抽空？'],
        summary: '先建立空间，再用人物反应保护线索被发现的瞬间。',
      },
      runId,
    });
    const candidate = agent.getCandidate(candidateId);
    await agent.close();

    const idempotencyKey = randomUUID();
    const [adopted, replay] = await Promise.all([
      service.adoptStoryboardPanelAgentCandidate({
        candidate,
        idempotencyKey,
        projectId: fixture.projectId,
      }),
      service.adoptStoryboardPanelAgentCandidate({
        candidate,
        idempotencyKey,
        projectId: fixture.projectId,
      }),
    ]);
    expect(replay).toEqual(adopted);
    expect(adopted.panelVersions).toHaveLength(2);
    expect(adopted.timingPlanVersion).toMatchObject({
      shotSequenceVersionId: sequence.shotSequenceVersionId,
      version: 1,
    });
    const workspace = await service.getWorkspace({
      projectId: fixture.projectId,
      scriptSceneId: fixture.ids.scene,
    });
    expect(workspace).toMatchObject({
      currentTimingPlan: {
        timingPlanVersionId: adopted.timingPlanVersion.timingPlanVersionId,
      },
      state: 'ready',
    });

    const database = new Database(fixture.databasePath, { readonly: true });
    try {
      expect(count(database, 'production_storyboard_panel_versions')).toBe(2);
      expect(count(database, 'production_storyboard_timing_plan_versions')).toBe(1);
      expect(count(database, 'production_storyboard_panel_agent_adoptions')).toBe(1);
      expect(count(database, 'production_storyboard_panel_agent_adoption_panels')).toBe(2);
      expect(count(database, 'production_storyboard_panel_agent_review_commands')).toBe(1);
      expect(database.pragma('foreign_key_check')).toEqual([]);
    } finally {
      database.close();
    }
    await fixture.library.close();
    await fixture.projects.close();
  });

  it('rejects forged Panel anchors, duration overflow and Artifact digest mismatch', async () => {
    const fixture = await createFixture();
    const shots = createService(fixture);
    await createShotSequenceFixture(fixture, shots);
    const service = createStoryboardService(fixture, shots, {
      artifactId: randomUUID(),
      mediaType: 'image/png',
      sha256: 'a'.repeat(64),
    });
    const draft = await service.createDraft({
      idempotencyKey: randomUUID(),
      projectId: fixture.projectId,
      reason: '建立校验草稿。',
      scriptSceneId: fixture.ids.scene,
    });
    const panel = required(draft.currentCheckpoint.content.panels[0]);
    await expect(
      service.saveDraft({
        content: {
          ...draft.currentCheckpoint.content,
          panels: [
            {
              ...panel,
              anchors: { ...panel.anchors, scriptBeatIds: [randomUUID()] },
            },
            ...draft.currentCheckpoint.content.panels.slice(1),
          ],
        },
        draftSessionId: draft.draftSessionId,
        expectedRevision: 0,
        idempotencyKey: randomUUID(),
        projectId: fixture.projectId,
      }),
    ).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
    await expect(
      service.saveDraft({
        content: {
          ...draft.currentCheckpoint.content,
          timingItems: draft.currentCheckpoint.content.timingItems.map((item, index) =>
            index === 0 ? { ...item, durationFrames: 97 } : item,
          ),
        },
        draftSessionId: draft.draftSessionId,
        expectedRevision: 0,
        idempotencyKey: randomUUID(),
        projectId: fixture.projectId,
      }),
    ).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
    await expect(
      service.saveDraft({
        content: {
          ...draft.currentCheckpoint.content,
          panels: [
            {
              ...panel,
              artifact: {
                artifactId: randomUUID(),
                expectedSha256: 'b'.repeat(64),
                source: 'imported',
              },
            },
            ...draft.currentCheckpoint.content.panels.slice(1),
          ],
        },
        draftSessionId: draft.draftSessionId,
        expectedRevision: 0,
        idempotencyKey: randomUUID(),
        projectId: fixture.projectId,
      }),
    ).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });

    const database = new Database(fixture.databasePath, { readonly: true });
    try {
      expect(count(database, 'production_storyboard_draft_checkpoints')).toBe(1);
      expect(count(database, 'production_storyboard_panel_versions')).toBe(0);
    } finally {
      database.close();
    }
    await fixture.library.close();
    await fixture.projects.close();
  });

  it('backs up and migrates a v18 project before appending Panel/Timing storage', async () => {
    const fixture = await createFixture();
    await fixture.library.close();
    await fixture.projects.close();
    const database = new Database(fixture.databasePath);
    try {
      database.pragma('foreign_keys = OFF');
      dropScreenplayAgentSchema(database);
      dropStoryboardPanelsSchema(database);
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
      'before-0019_project_storyboard_panels_timing',
    );
    const manifest = JSON.parse(
      await readFile(path.join(backupRoot, 'backup-manifest.json'), 'utf8'),
    ) as {
      readonly beforeMigrationId: string;
      readonly sourceDatabaseMigrations: readonly string[];
    };
    expect(manifest.beforeMigrationId).toBe('0019_project_storyboard_panels_timing');
    expect(manifest.sourceDatabaseMigrations.at(-1)).toBe('0018_project_shot_contracts');
    const migrated = new Database(fixture.databasePath, { readonly: true });
    try {
      expect(tableExists(migrated, 'production_storyboard_panels')).toBe(true);
      expect(migrated.pragma('foreign_key_check')).toEqual([]);
    } finally {
      migrated.close();
    }
  });
});

describe('Production Storyboard Continuity, Animatic and Release', () => {
  it('persists deviation-aware pre-generation evaluation, Animatic and Release lifecycle', async () => {
    const fixture = await createFixture();
    const shots = createService(fixture);
    const planA = await shots.createPlan({
      draft: {
        ...createDraft(fixture, fixture.ids.shotA),
        continuityIntents: [
          {
            dimension: 'screen_direction',
            entryState: '人物由画面左侧进入。',
            exitState: '人物保持在画面左侧。',
            note: '保持屏幕方向。',
            transition: 'maintain',
          },
        ],
      },
      idempotencyKey: randomUUID(),
      projectId: fixture.projectId,
      reason: '建立 A 镜头连续性合同。',
    });
    const planB = await shots.createPlan({
      draft: {
        ...createDraft(fixture, fixture.ids.shotB),
        continuityIntents: [
          {
            dimension: 'screen_direction',
            entryState: '人物位于画面右侧。',
            exitState: '人物保持在画面右侧。',
            note: '有意反转屏幕方向。',
            transition: 'maintain',
          },
        ],
      },
      idempotencyKey: randomUUID(),
      projectId: fixture.projectId,
      reason: '建立 B 镜头连续性合同。',
    });
    const sequence = await shots.createSequence({
      draft: {
        expectedCurrentVersionId: null,
        items: [planA, planB].map((plan) => ({
          existingSequenceItemId: null,
          shotPlanVersionId: plan.shotPlanVersionId,
          targetDurationFrames: 72,
          transitionIn: 'cut' as const,
          transitionOut: 'cut' as const,
        })),
        scriptSceneRef: { scriptSceneId: fixture.ids.scene, version: 1 },
        shotSequenceId: fixture.ids.sequence,
      },
      idempotencyKey: randomUUID(),
      projectId: fixture.projectId,
      reason: '建立连续性测试镜头序列。',
    });
    const panels = createStoryboardService(fixture, shots);
    const draft = await panels.createDraft({
      idempotencyKey: randomUUID(),
      projectId: fixture.projectId,
      reason: '建立连续性测试分镜。',
      scriptSceneId: fixture.ids.scene,
    });
    const submitted = await panels.submitDraft({
      draftSessionId: draft.draftSessionId,
      expectedRevision: 0,
      idempotencyKey: randomUUID(),
      projectId: fixture.projectId,
      reason: '提交连续性测试分镜。',
    });
    const releaseService = createReleaseService(fixture, shots, panels);
    const evaluateIntent = {
      expectedCurrentReportVersionId: null,
      idempotencyKey: randomUUID(),
      projectId: fixture.projectId,
      reason: '评估相邻镜头屏幕方向。',
      scriptSceneId: fixture.ids.scene,
    };
    const reportV1 = await releaseService.evaluate(evaluateIntent);
    await expect(releaseService.evaluate(evaluateIntent)).resolves.toEqual(reportV1);
    expect(reportV1).toMatchObject({ overallResult: 'warning', version: 1 });
    expect(reportV1.continuityEdges[0]).toMatchObject({ cutFrame: 72 });
    const obligation = required(reportV1.continuityObligations[0]);
    const edge = required(reportV1.continuityEdges[0]);
    const hardReport = continuityEvaluationReportSchema.parse({
      ...reportV1,
      continuityObligations: reportV1.continuityObligations.map((item) => ({
        ...item,
        allowIntentionalDeviation: false,
        constraint: 'must_change' as const,
      })),
      items: reportV1.items.map((item) => ({
        ...item,
        deviationVersionId: null,
        message: '屏幕方向未满足必须变化的硬连续性义务。',
        outcome: 'fail' as const,
      })),
      overallResult: 'fail',
    });
    expect(() =>
      buildIntentionalDeviation({
        createdAt: new Date().toISOString(),
        current: null,
        id: randomUUID,
        payload: {
          continuityObligationVersionId: obligation.continuityObligationVersionId,
          continuityReportVersionId: hardReport.continuityReportVersionId,
          creativeIntent: '尝试绕过硬门禁。',
          evidencePanelVersionIds: [edge.fromPanelVersionId, edge.toPanelVersionId],
          expectedCurrentDeviationVersionId: null,
          idempotencyKey: randomUUID(),
          projectId: fixture.projectId,
          reason: '硬门禁不可偏离。',
        },
        report: hardReport,
      }),
    ).toThrow(/cannot be intentionally deviated/u);
    const deviation = await releaseService.recordDeviation({
      continuityObligationVersionId: obligation.continuityObligationVersionId,
      continuityReportVersionId: reportV1.continuityReportVersionId,
      creativeIntent: '用跳轴强化角色认知反转。',
      evidencePanelVersionIds: [edge.fromPanelVersionId, edge.toPanelVersionId],
      expectedCurrentDeviationVersionId: null,
      idempotencyKey: randomUUID(),
      projectId: fixture.projectId,
      reason: '记录有意的屏幕方向偏离。',
    });
    const reportV2 = await releaseService.evaluate({
      expectedCurrentReportVersionId: reportV1.continuityReportVersionId,
      idempotencyKey: randomUUID(),
      projectId: fixture.projectId,
      reason: '应用有意偏离后重新评估。',
      scriptSceneId: fixture.ids.scene,
    });
    expect(reportV2).toMatchObject({
      overallResult: 'pass',
      parentVersionId: reportV1.continuityReportVersionId,
      version: 2,
    });
    expect(reportV2.items[0]).toMatchObject({
      deviationVersionId: deviation.intentionalDeviationVersionId,
      outcome: 'intentional_deviation',
    });
    const firstOccurrence = required(submitted.timingPlanVersion.items[0]);
    await expect(
      releaseService.createAnimatic({
        draft: {
          expectedCurrentVersionId: null,
          previewArtifact: { artifactId: randomUUID(), expectedSha256: 'e'.repeat(64) },
          scratchCues: [],
          timingPlanVersionId: submitted.timingPlanVersion.timingPlanVersionId,
        },
        idempotencyKey: randomUUID(),
        projectId: fixture.projectId,
        reason: '验证错误 Artifact 摘要被拒绝。',
        scriptSceneId: fixture.ids.scene,
      }),
    ).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
    await expect(
      releaseService.createAnimatic({
        draft: {
          expectedCurrentVersionId: null,
          previewArtifact: null,
          scratchCues: [
            {
              cueId: randomUUID(),
              kind: 'dialogue',
              label: '越界 scratch dialogue',
              recordEndFrameExclusive: submitted.timingPlanVersion.totalDurationFrames + 1,
              recordStartFrame: firstOccurrence.recordStartFrame,
              scriptDialogueLineId: fixture.ids.dialogue,
              sequenceItemId: firstOccurrence.sequenceItemId,
              soundIntentOrdinal: null,
            },
          ],
          timingPlanVersionId: submitted.timingPlanVersion.timingPlanVersionId,
        },
        idempotencyKey: randomUUID(),
        projectId: fixture.projectId,
        reason: '验证越界 Cue 被拒绝。',
        scriptSceneId: fixture.ids.scene,
      }),
    ).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
    const beforeAnimatic = new Database(fixture.databasePath, { readonly: true });
    try {
      expect(count(beforeAnimatic, 'production_storyboard_animatic_timeline_versions')).toBe(0);
      expect(count(beforeAnimatic, 'production_storyboard_release_commands')).toBe(3);
    } finally {
      beforeAnimatic.close();
    }
    const animatic = await releaseService.createAnimatic({
      draft: {
        expectedCurrentVersionId: null,
        previewArtifact: null,
        scratchCues: [
          {
            cueId: randomUUID(),
            kind: 'dialogue',
            label: 'Scratch dialogue',
            recordEndFrameExclusive: firstOccurrence.recordStartFrame + 24,
            recordStartFrame: firstOccurrence.recordStartFrame,
            scriptDialogueLineId: fixture.ids.dialogue,
            sequenceItemId: firstOccurrence.sequenceItemId,
            soundIntentOrdinal: null,
          },
        ],
        timingPlanVersionId: submitted.timingPlanVersion.timingPlanVersionId,
      },
      idempotencyKey: randomUUID(),
      projectId: fixture.projectId,
      reason: '建立整数帧 Animatic。',
      scriptSceneId: fixture.ids.scene,
    });
    expect(animatic).toMatchObject({ totalDurationFrames: 144, version: 1 });
    expect(animatic.panelClips.map((clip) => clip.recordStartFrame)).toEqual([0, 72]);
    expect(animatic.occurrenceTransitions).toHaveLength(2);
    const animaticV2 = await releaseService.createAnimatic({
      draft: {
        expectedCurrentVersionId: animatic.animaticTimelineVersionId,
        previewArtifact: null,
        scratchCues: [],
        timingPlanVersionId: submitted.timingPlanVersion.timingPlanVersionId,
      },
      idempotencyKey: randomUUID(),
      projectId: fixture.projectId,
      reason: '移除 scratch cue 并建立下一版 Animatic。',
      scriptSceneId: fixture.ids.scene,
    });
    expect(animaticV2).toMatchObject({
      parentVersionId: animatic.animaticTimelineVersionId,
      version: 2,
    });
    const released = await releaseService.publish({
      animaticTimelineVersionId: animaticV2.animaticTimelineVersionId,
      changeSummary: '发布首版手工分镜。',
      compatibilityDeclaration: '锁定当前剧本、视觉、导演、镜头与分镜版本。',
      continuityReportVersionId: reportV2.continuityReportVersionId,
      expectedCurrentReleaseId: null,
      idempotencyKey: randomUUID(),
      projectId: fixture.projectId,
    });
    expect(released).toMatchObject({ lifecycle: 'released', releaseSequence: 1 });
    expect(released.shotSequenceVersionId).toBe(sequence.shotSequenceVersionId);
    const workspace = await releaseService.getWorkspace({
      projectId: fixture.projectId,
      scriptSceneId: fixture.ids.scene,
      storyboardReleaseId: null,
    });
    expect(workspace).toMatchObject({
      currentReleaseId: released.storyboardReleaseId,
      issues: [],
      state: 'released',
    });
    expect(workspace.animaticTimelineVersions).toHaveLength(2);
    expect(
      workspace.animaticTimelineVersions.map((item) => item.animaticTimelineVersionId),
    ).toContain(animatic.animaticTimelineVersionId);
    const revoked = await releaseService.revoke({
      idempotencyKey: randomUUID(),
      projectId: fixture.projectId,
      reason: '验证显式撤销保留历史。',
      storyboardReleaseId: released.storyboardReleaseId,
    });
    expect(revoked.lifecycle).toBe('revoked');

    const database = new Database(fixture.databasePath, { readonly: true });
    try {
      expect(count(database, 'production_storyboard_continuity_report_versions')).toBe(2);
      expect(count(database, 'production_storyboard_intentional_deviation_versions')).toBe(1);
      expect(count(database, 'production_storyboard_animatic_timeline_versions')).toBe(2);
      expect(count(database, 'production_storyboard_animatic_occurrence_transitions')).toBe(4);
      expect(count(database, 'production_storyboard_releases')).toBe(1);
      expect(count(database, 'production_storyboard_release_change_sets')).toBe(5);
      expect(count(database, 'production_storyboard_release_change_fields')).toBe(14);
      expect(count(database, 'production_storyboard_release_impact_assessments')).toBe(5);
      expect(count(database, 'production_storyboard_release_impact_items')).toBe(10);
      expect(count(database, 'production_storyboard_release_commands')).toBe(7);
      expect(count(database, 'production_storyboard_release_audit_log')).toBe(7);
      expect(count(database, 'production_storyboard_release_outbox')).toBe(7);
      expect(database.pragma('foreign_key_check')).toEqual([]);
    } finally {
      database.close();
    }
    await fixture.library.close();
    await fixture.projects.close();
  });

  it('backs up and migrates a v19 project before appending Continuity/Release storage', async () => {
    const fixture = await createFixture();
    await fixture.library.close();
    await fixture.projects.close();
    const database = new Database(fixture.databasePath);
    try {
      database.pragma('foreign_keys = OFF');
      dropScreenplayAgentSchema(database);
      dropStoryboardReleaseSchema(database);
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
      'before-0020_project_storyboard_continuity_release',
    );
    const manifest = JSON.parse(
      await readFile(path.join(backupRoot, 'backup-manifest.json'), 'utf8'),
    ) as {
      readonly beforeMigrationId: string;
      readonly sourceDatabaseMigrations: readonly string[];
    };
    expect(manifest.beforeMigrationId).toBe('0020_project_storyboard_continuity_release');
    expect(manifest.sourceDatabaseMigrations.at(-1)).toBe('0019_project_storyboard_panels_timing');
    const migrated = new Database(fixture.databasePath, { readonly: true });
    try {
      expect(tableExists(migrated, 'production_storyboard_releases')).toBe(true);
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
    directingPlans: {
      getSceneDirectingAgentContext: () =>
        Promise.reject(new Error('Not used in Shot contract integration tests.')),
      getWorkspace: () => Promise.resolve(fixture.directingWorkspace),
    },
    idGenerator: { generate: randomUUID },
    logger,
    projectScopes: fixture.projects,
    visualBibles: { get: () => Promise.resolve(fixture.visualWorkspace) },
  });
}

async function createShotSequenceFixture(
  fixture: Awaited<ReturnType<typeof createFixture>>,
  service: ShotContractsService,
) {
  const planA = await service.createPlan({
    draft: createDraft(fixture, fixture.ids.shotA),
    idempotencyKey: randomUUID(),
    projectId: fixture.projectId,
    reason: '建立主镜头合同。',
  });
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
  return { planA, planB, sequence };
}

function createStoryboardService(
  fixture: Awaited<ReturnType<typeof createFixture>>,
  shots: ShotContractsService,
  artifact = {
    artifactId: randomUUID(),
    mediaType: 'image/png' as const,
    sha256: 'a'.repeat(64),
  },
): StoryboardPanelsService {
  return new StoryboardPanelsService({
    artifacts: {
      resolveActiveArtifactRef: (_projectId, artifactId) =>
        Promise.resolve({
          ...artifact,
          artifactId,
          byteSize: 1,
          displayName: 'panel.png',
          importedAt: '2026-08-24T00:00:00.000Z',
          state: 'active' as const,
          storeId: `project:${fixture.projectId}`,
          trashedAt: null,
        }),
    },
    clock: { now: () => new Date().toISOString() },
    idGenerator: { generate: randomUUID },
    logger,
    projectScopes: fixture.projects,
    shots,
  });
}

function createReleaseService(
  fixture: Awaited<ReturnType<typeof createFixture>>,
  shots: ShotContractsService,
  panels: StoryboardPanelsService,
): StoryboardReleaseService {
  return new StoryboardReleaseService({
    artifacts: {
      resolveActiveArtifactRef: (_projectId, artifactId) =>
        Promise.resolve({
          artifactId,
          byteSize: 1,
          displayName: 'animatic.mp4',
          importedAt: '2026-08-24T00:00:00.000Z',
          mediaType: 'video/mp4',
          sha256: 'd'.repeat(64),
          state: 'active',
          storeId: `project:${fixture.projectId}`,
          trashedAt: null,
        }),
    },
    clock: { now: () => new Date().toISOString() },
    idGenerator: { generate: randomUUID },
    logger,
    panels,
    projectScopes: fixture.projects,
    shots,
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
