import { randomUUID } from 'node:crypto';
import {
  autonomousSceneCreationRunSchema,
  type AutonomousSceneCreationRun,
} from '@narrativeos/contracts';
import { describe, expect, it } from 'vitest';
import { sceneProductionReceipt } from './scene-production-receipt';

function run(overrides: Partial<AutonomousSceneCreationRun> = {}): AutonomousSceneCreationRun {
  return autonomousSceneCreationRunSchema.parse({
    runId: randomUUID(),
    projectId: randomUUID(),
    scriptSceneId: randomUUID(),
    activeStageId: 'shots',
    authorization: 'user_scoped_auto_adopt',
    policy: 'auto_adopt_with_gates',
    blocked: {
      code: 'AGENT_MODEL_STEP_BUDGET_EXCEEDED',
      message: 'camera.angleTechniqueIndex 必须是 null。',
      stageId: 'shots',
    },
    failure: null,
    childRunId: null,
    createdAt: '2026-09-09T00:00:00.000Z',
    updatedAt: '2026-09-09T00:00:01.000Z',
    completedAt: null,
    completedStageIds: ['directing'],
    progress: { completed: 1, total: 3 },
    resumeCount: 0,
    stageAttempt: 1,
    status: 'blocked',
    target: 'storyboard_formal',
    version: 2,
    ...overrides,
  });
}

describe('scene production receipt', () => {
  it('reports the current failure and remaining work without promoting reused stages to new outputs', () => {
    const receipt = sceneProductionReceipt(run(), false);
    expect(receipt).toMatchObject({
      status: 'blocked',
      currentStage: '镜头设计',
      stageAttempt: 1,
      completedOrReusedStages: ['场面导演'],
      remainingStages: ['镜头设计', '文字分镜、连续性与文字时间轴'],
      issue: '系统已自动尝试 1 次，模型生成的镜头机位仍未符合拍摄规则。',
      issueCode: 'AGENT_MODEL_STEP_BUDGET_EXCEEDED',
    });
    expect(receipt.message).toContain('本次文字流程未完成');
    expect(receipt.message).toContain('已有镜头、画板或时间轴不能当成本次全部完成');
    expect(receipt.message).not.toContain('继续等待');
    expect(receipt.issue).not.toContain('angleTechniqueIndex');
  });

  it('distinguishes running, cancelled and failed tasks from completion', () => {
    const running = run({ status: 'running', blocked: null, childRunId: randomUUID() });
    expect(sceneProductionReceipt(running, true).message).toContain('仍在后台自动修复');
    expect(sceneProductionReceipt(running, false).message).toContain('任务尚在执行');
    const cancelled = run({
      status: 'cancelled',
      activeStageId: null,
      blocked: null,
      completedAt: '2026-09-09T00:00:02.000Z',
    });
    expect(sceneProductionReceipt(cancelled, false).message).toContain('已取消');
    const failed = run({
      status: 'failed',
      activeStageId: null,
      blocked: null,
      failure: { code: 'SAVE_FAILED', message: '保存失败' },
      completedAt: '2026-09-09T00:00:02.000Z',
    });
    expect(sceneProductionReceipt(failed, false)).toMatchObject({
      issue: '保存失败',
      issueCode: 'SAVE_FAILED',
    });
  });

  it('only marks a completed text workflow complete and retains the media boundary', () => {
    const completed = run({
      status: 'completed',
      blocked: null,
      activeStageId: null,
      stageAttempt: 0,
      completedStageIds: ['directing', 'shots', 'storyboard_panels'],
      progress: { completed: 3, total: 3 },
      completedAt: '2026-09-09T00:00:02.000Z',
    });
    const receipt = sceneProductionReceipt(completed, false);
    expect(receipt.remainingStages).toEqual([]);
    expect(receipt.issue).toBeNull();
    expect(receipt.message).toContain('本次文字流程已完成');
    expect(receipt.message).toContain('复用');
    expect(receipt.message).toContain('没有生成图片或视频');
  });
});
