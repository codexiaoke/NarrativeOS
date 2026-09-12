type Receipt = Record<string, unknown>;

export interface ScreenplayRepairFeedback {
  reviewedVersionId: string;
  findings: unknown;
  editorial: unknown;
}

/** One creation, at most one evidence-directed repair, and a review of each saved version. */
export async function runInternalScreenplayWorkflow(options: {
  sceneKey?: string;
  create(): Promise<Receipt>;
  review(): Promise<Receipt>;
  repair(feedback: ScreenplayRepairFeedback): Promise<Receipt>;
}): Promise<Receipt> {
  let saved = await options.create();
  let repairAttempts = 0;
  const reviewSaved = async () => {
    try {
      const quality = await options.review();
      if (typeof saved.versionId === 'string' && quality.reviewedVersionId !== saved.versionId)
        throw new Error('审读对应的版本与本次保存版本不一致，请检查当前正式版本。');
      if (typeof saved.version === 'number' && quality.reviewedVersion !== saved.version)
        throw new Error('审读对应的版本与本次保存版本不一致，请检查当前正式版本。');
      return quality;
    } catch (error) {
      return {
        qualityPending: true,
        episodeAccepted: false,
        qualityError: error instanceof Error ? error.message.slice(0, 500) : '审读失败',
        automaticReviewStopped: true,
        nextRequiredAction:
          '报告已保存的正式版本和本次审读失败原因；同一任务不再重跑审读或创作，等待新的用户任务。',
        recoveryWarning: '剧本已保存，审读尚未完成；请检查正式版本，不要重新生成。',
      };
    }
  };
  const quality = await reviewSaved();
  const finish = (review: Receipt) => ({ ...saved, ...review, repairAttempts });
  if (quality.repairRequired !== true || quality.episodeAccepted === true) return finish(quality);
  if (
    quality.sourceReviewRequired === true ||
    quality.blockedByScope === true ||
    quality.timingReviewPending === true
  )
    return finish(quality);
  const findings = Array.isArray(quality.episodeFindings)
    ? (quality.episodeFindings as Receipt[])
    : [];
  const editorial = quality.editorial as Receipt | undefined;
  // Free-form editorial notes do not provide a reliable scene identity. A local
  // repair must have formal, scene-keyed findings rather than guessing its scope.
  if (
    options.sceneKey &&
    (editorial?.accepted === false ||
      findings.some((f) => f.severity !== 'P2' && f.sceneKey !== options.sceneKey))
  )
    return finish({
      ...quality,
      automaticRepairStopped: true,
      repairStopReason: 'scope_review',
      nextRequiredAction:
        '正文已保存；问题超出本场或缺少可靠场次定位，请说明待复核项，不扩大范围或重复生成。',
    });
  if (typeof quality.reviewedVersionId !== 'string' || (!findings.length && !editorial))
    return finish({
      ...quality,
      automaticRepairStopped: true,
      repairStopReason: 'missing_evidence',
      nextRequiredAction: '正文已保存，但缺少可定位的返修证据；不要重新生成。',
    });
  repairAttempts = 1;
  try {
    saved = await options.repair({
      reviewedVersionId: quality.reviewedVersionId,
      findings,
      editorial,
    });
  } catch (error) {
    return finish({
      ...quality,
      automaticRepairStopped: true,
      repairStopReason: 'repair_failed',
      repairError: error instanceof Error ? error.message.slice(0, 500) : '返修失败',
      nextRequiredAction:
        '已保留上次保存版本；返修未确认完成，请核对具体错误和正式版本，不自动重新生成。',
    });
  }
  const repairedQuality = await reviewSaved();
  return finish({
    ...repairedQuality,
    ...(repairedQuality.repairRequired === true && repairedQuality.episodeAccepted !== true
      ? {
          automaticRepairStopped: true,
          repairStopReason: 'repair_exhausted',
          nextRequiredAction:
            '已完成一次内部返修并检查实际版本，仍有待解决问题。说明真实结果，不宣称验收通过，不自动重新生成。',
        }
      : {}),
  });
}
