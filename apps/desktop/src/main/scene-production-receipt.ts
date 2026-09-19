import type {
  AutonomousSceneCreationRun,
  AutonomousSceneCreationStageId,
} from '@narrativeos/contracts';

const STAGES = ['directing', 'shots', 'storyboard_panels'] as const;

export function sceneProductionReceipt(run: AutonomousSceneCreationRun, waitExpired: boolean) {
  const stopped = ['blocked', 'failed', 'cancelled'].includes(run.status);
  const currentStage = run.activeStageId === null ? null : stageLabel(run.activeStageId);
  const issueCode = run.blocked?.code ?? run.failure?.code ?? null;
  const issue = presentSceneProductionIssue(
    issueCode,
    run.blocked?.message ?? run.failure?.message ?? null,
    run.stageAttempt,
  );
  return {
    contractVersion: 1,
    status: run.status,
    currentStage,
    stageAttempt: run.stageAttempt,
    progress: run.progress,
    completedOrReusedStages: run.completedStageIds.map(stageLabel),
    remainingStages: STAGES.filter((stage) => !run.completedStageIds.includes(stage)).map(
      stageLabel,
    ),
    issue,
    issueCode,
    completedAt: run.completedAt,
    waitExpired,
    message:
      run.status === 'completed'
        ? '本次文字流程已完成，阶段包含本次更新或复用的有效成果；请按正式作品摘要汇报。没有生成图片或视频，也不代表影像质量通过。'
        : stopped
          ? `本次文字流程未完成，已${run.status === 'cancelled' ? '取消' : '停止'}${currentStage === null ? '' : `于${currentStage}`}。以本回执 issue 为本次失败依据，不沿用历史失败原因；保留已就绪阶段，已有镜头、画板或时间轴不能当成本次全部完成。简短说明剩余阶段，不重复启动已停止的任务。`
          : waitExpired
            ? '任务仍在后台自动修复，无需用户催促。不要重复启动本场或连续轮询；如果用户已委托多场文字分镜，接续启动授权范围内尚未派发的其他场，每场一次。全部已派发后说明仍在后台处理，不能声称全部完成，也不能把下一场留给用户再次授权。'
            : '任务尚在执行，已就绪阶段可能来自本次更新或复用。需要继续等待时调用 storyboard.get_scene_task 并设置 waitForCompletion=true；不要重复启动。',
  };
}

function presentSceneProductionIssue(
  code: string | null,
  message: string | null,
  attempts: number,
): string | null {
  if (message === null) return null;
  const attemptText = attempts > 0 ? `系统已自动尝试 ${String(attempts)} 次，` : '';
  if (/(?:angleTechniqueIndex|camera\/|must be null)/iu.test(message))
    return `${attemptText}模型生成的镜头机位仍未符合拍摄规则。`;
  if (/(?:required coverage|dialogue line|对白.*覆盖|覆盖.*对白)/iu.test(message))
    return `${attemptText}镜头方案仍未覆盖剧本要求的全部对白。`;
  if (
    code === 'STAGE_RETRY_LIMIT' ||
    /(?:MODEL_OUTPUT|结构校验|schema|validation|invalid|required)/iu.test(message)
  )
    return `${attemptText}本阶段生成内容仍未通过结构与连续性检查。`;
  const firstLine = message.split('\n', 1)[0]?.trim() ?? '';
  if (firstLine === '' || !/[\u3400-\u9fff]/u.test(firstLine))
    return `${attemptText}本阶段没有得到可采用的结果。`;
  return firstLine.length <= 180 ? firstLine : `${firstLine.slice(0, 177)}…`;
}

function stageLabel(stageId: AutonomousSceneCreationStageId): string {
  return {
    directing: '场面导演',
    shots: '镜头设计',
    storyboard_panels: '文字分镜、连续性与文字时间轴',
  }[stageId];
}
