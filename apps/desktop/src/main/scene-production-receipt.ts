import type {
  AutonomousSceneCreationRun,
  AutonomousSceneCreationStageId,
} from '@narrativeos/contracts';

const STAGES = ['directing', 'shots', 'storyboard_panels'] as const;

export function sceneProductionReceipt(run: AutonomousSceneCreationRun, waitExpired: boolean) {
  const stopped = ['blocked', 'failed', 'cancelled'].includes(run.status);
  const currentStage = run.activeStageId === null ? null : stageLabel(run.activeStageId);
  return {
    contractVersion: 1,
    status: run.status,
    currentStage,
    progress: run.progress,
    completedOrReusedStages: run.completedStageIds.map(stageLabel),
    remainingStages: STAGES.filter((stage) => !run.completedStageIds.includes(stage)).map(
      stageLabel,
    ),
    issue: run.blocked?.message ?? run.failure?.message ?? null,
    issueCode: run.blocked?.code ?? run.failure?.code ?? null,
    completedAt: run.completedAt,
    waitExpired,
    message:
      run.status === 'completed'
        ? '本次文字流程已完成，阶段包含本次更新或复用的有效成果；请按正式作品摘要汇报。没有生成图片或视频，也不代表影像质量通过。'
        : stopped
          ? `本次文字流程未完成，已${run.status === 'cancelled' ? '取消' : '停止'}${currentStage === null ? '' : `于${currentStage}`}。以本回执 issue 为本次失败依据，不沿用历史失败原因；保留已就绪阶段，已有镜头、画板或时间轴不能当成本次全部完成。简短说明剩余阶段，不重复启动已停止的任务。`
          : waitExpired
            ? '宿主等待已到时限，任务仍在后台执行。调用 storyboard.get_scene_task 并设置 waitForCompletion=true 等待同一任务；不要重复启动或称已完成。'
            : '任务尚在执行，已就绪阶段可能来自本次更新或复用。需要继续等待时调用 storyboard.get_scene_task 并设置 waitForCompletion=true；不要重复启动。',
  };
}

function stageLabel(stageId: AutonomousSceneCreationStageId): string {
  return {
    directing: '场面导演',
    shots: '镜头设计',
    storyboard_panels: '文字分镜、连续性与文字时间轴',
  }[stageId];
}
