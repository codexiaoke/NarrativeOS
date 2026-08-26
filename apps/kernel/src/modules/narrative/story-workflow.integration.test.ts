import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import {
  createNarrativeActivateStoryWorkflowStageRequest,
  createNarrativeCompleteStoryWorkflowStageRequest,
  createNarrativeGetStoryWorkflowRequest,
  createNarrativeInitializeRequest,
  createProjectCreateRequest,
  type DeliveryClassificationSelection,
} from '@narrativeos/contracts';
import Database from 'better-sqlite3';
import { afterEach, describe, expect, it } from 'vitest';

import { createKernelService } from '../../kernel-service';
import { confirmTargetNarrativeClassification } from '../../test-support/narrative-classification';
import { seedCompleteStoryCore } from '../../test-support/story-core';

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

describe('guided story development workflow', () => {
  it('stays synthetic until the first command, then versions explicit stage confirmations', async () => {
    const workspaceRoot = await mkdtemp(path.join(os.tmpdir(), 'narrativeos-story-workflow-'));
    cleanupPaths.push(workspaceRoot);
    const service = await createKernelService({ logger, workspaceRoot });
    const created = await service.handle(
      createProjectCreateRequest(randomUUID(), {
        creationSource: 'blank',
        deliveryClassification,
        idempotencyKey: randomUUID(),
        name: '引导式故事工作流',
      }),
    );
    if (created?.ok !== true || created.operation !== 'project.create') {
      throw new Error('Project creation failed.');
    }
    const projectId = created.result.projectId;
    const synthetic = await service.handle(
      createNarrativeGetStoryWorkflowRequest(randomUUID(), projectId),
    );
    if (synthetic?.ok !== true || synthetic.operation !== 'narrative.getStoryDevelopmentWorkflow') {
      throw new Error('Synthetic story workflow query failed.');
    }
    expect(synthetic.result).toMatchObject({
      activeStageId: 'creative_brief',
      progress: { completed: 0, stale: 0, total: 8 },
      version: 0,
      workflowRunId: null,
    });
    expect(synthetic.result.stages[0]?.readiness).toBe('blocked');

    const databasePath = path.join(
      workspaceRoot,
      'projects',
      `${projectId}.nosproj`,
      'project.sqlite',
    );
    const beforeCommand = new Database(databasePath, { readonly: true });
    try {
      expect(
        beforeCommand.prepare('SELECT COUNT(*) AS count FROM narrative_story_workflow_runs').get(),
      ).toEqual({ count: 0 });
    } finally {
      beforeCommand.close();
    }

    const initialized = await service.handle(
      createNarrativeInitializeRequest(randomUUID(), {
        idempotencyKey: randomUUID(),
        logline: '守塔人必须在风暴前修复最后一盏灯。',
        mode: 'original',
        projectId,
        title: '最后的灯塔',
      }),
    );
    expect(initialized?.ok).toBe(true);
    await confirmTargetNarrativeClassification(service, projectId);
    const completeBriefKey = randomUUID();
    const completeBriefPayload = {
      expectedWorkflowVersion: 0,
      idempotencyKey: completeBriefKey,
      projectId,
      reason: '创作模式、目标正典和本体基线已经确认。',
      stageId: 'creative_brief',
    } as const;
    const completedBrief = await service.handle(
      createNarrativeCompleteStoryWorkflowStageRequest(randomUUID(), completeBriefPayload),
    );
    if (
      completedBrief?.ok !== true ||
      completedBrief.operation !== 'narrative.completeStoryDevelopmentStage'
    ) {
      throw new Error(`Creative brief completion failed: ${JSON.stringify(completedBrief)}`);
    }
    expect(completedBrief.result).toMatchObject({ version: 1, workflowRunId: expect.any(String) });
    expect(completedBrief.result.stages[0]?.readiness).toBe('complete');

    const replay = await service.handle(
      createNarrativeCompleteStoryWorkflowStageRequest(randomUUID(), completeBriefPayload),
    );
    expect(replay).toMatchObject({ ok: true, result: { version: 1 } });

    seedCompleteStoryCore(workspaceRoot, projectId);

    const activateKey = randomUUID();
    const activatedCore = await service.handle(
      createNarrativeActivateStoryWorkflowStageRequest(randomUUID(), {
        expectedWorkflowVersion: 1,
        idempotencyKey: activateKey,
        projectId,
        stageId: 'story_core',
      }),
    );
    if (
      activatedCore?.ok !== true ||
      activatedCore.operation !== 'narrative.activateStoryDevelopmentStage'
    ) {
      throw new Error('Story Core activation failed.');
    }
    expect(activatedCore.result).toMatchObject({ activeStageId: 'story_core', version: 2 });
    expect(activatedCore.result.stages[1]).toMatchObject({ isActive: true, readiness: 'ready' });

    const completedCore = await service.handle(
      createNarrativeCompleteStoryWorkflowStageRequest(randomUUID(), {
        expectedWorkflowVersion: 2,
        idempotencyKey: randomUUID(),
        projectId,
        reason: '标题和一句话故事已确认，主题方向稍后继续迭代。',
        stageId: 'story_core',
      }),
    );
    expect(completedCore).toMatchObject({
      ok: true,
      result: { progress: { completed: 2 }, version: 3 },
    });

    const reusedKey = await service.handle(
      createNarrativeActivateStoryWorkflowStageRequest(randomUUID(), {
        expectedWorkflowVersion: 3,
        idempotencyKey: activateKey,
        projectId,
        stageId: 'world_building',
      }),
    );
    expect(reusedKey).toMatchObject({ error: { code: 'CONFLICT' }, ok: false });

    const database = new Database(databasePath, { readonly: true });
    try {
      expect(
        database
          .prepare(
            `SELECT
              (SELECT COUNT(*) FROM narrative_story_workflow_runs) AS runs,
              (SELECT COUNT(*) FROM narrative_story_workflow_stage_completions) AS completions,
              (SELECT COUNT(*) FROM narrative_story_workflow_audit_log) AS audits,
              (SELECT COUNT(*) FROM narrative_story_workflow_outbox) AS outbox`,
          )
          .get(),
      ).toEqual({ audits: 3, completions: 2, outbox: 3, runs: 1 });
      expect(database.pragma('integrity_check')).toEqual([{ integrity_check: 'ok' }]);
      expect(database.pragma('foreign_key_check')).toEqual([]);
    } finally {
      database.close();
      await service.close();
    }
  });

  it('refuses to complete a blocked or non-active stage', async () => {
    const workspaceRoot = await mkdtemp(path.join(os.tmpdir(), 'narrativeos-story-workflow-'));
    cleanupPaths.push(workspaceRoot);
    const service = await createKernelService({ logger, workspaceRoot });
    const created = await service.handle(
      createProjectCreateRequest(randomUUID(), {
        creationSource: 'blank',
        deliveryClassification,
        idempotencyKey: randomUUID(),
        name: '门禁测试',
      }),
    );
    if (created?.ok !== true || created.operation !== 'project.create')
      throw new Error('Project creation failed.');
    const response = await service.handle(
      createNarrativeCompleteStoryWorkflowStageRequest(randomUUID(), {
        expectedWorkflowVersion: 0,
        idempotencyKey: randomUUID(),
        projectId: created.result.projectId,
        reason: '试图跳过故事初始化。',
        stageId: 'creative_brief',
      }),
    );
    expect(response).toMatchObject({ error: { code: 'VALIDATION_ERROR' }, ok: false });
    await service.close();
  });
});
