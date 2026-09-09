/** Keep source evidence readable without asking the main Agent to remap internal indices. */
export function sceneCandidateIssue(
  run: { errorCode: string | null; errorMessage?: string | null | undefined } | null,
): {
  issueCode?: string;
  issue?: string;
  candidateGenerationFailure?: { code: string; message: string };
  resultScope?: string;
  reportingInstruction?: string;
} {
  if (!run?.errorCode) return {};
  const original = {
    issueCode: run.errorCode,
    issue: run.errorMessage || run.errorCode,
    candidateGenerationFailure: {
      code: run.errorCode,
      message:
        run.errorCode === 'AGENT_REQUEST_SCHEMA_INVALID'
          ? '内部生成或返修请求未通过参数校验，本次未交付新候选。已有正式作品保留。'
          : `本次未交付新候选，已有正式作品保留。原因：${run.errorMessage || run.errorCode}`,
    },
  };
  if (run.errorCode === 'SHOT_SEMANTIC_REVIEW_FAILED' && run.errorMessage) {
    const review = readableShotReview(run.errorMessage);
    if (review !== null)
      return {
        ...original,
        issue: review,
        candidateGenerationFailure: {
          code: run.errorCode,
          message: `本次分镜候选未通过内容检查，未保存或采用。${review}`,
        },
      };
  }
  if (run.errorCode !== 'SHOT_STAGING_SOURCE_CONFLICT' || !run.errorMessage) return original;
  try {
    const data: unknown = JSON.parse(run.errorMessage);
    if (
      typeof data !== 'object' ||
      data === null ||
      !('findings' in data) ||
      !Array.isArray(data.findings)
    )
      return original;
    const explanations = data.findings.map((finding: unknown) =>
      typeof finding === 'object' &&
      finding !== null &&
      'explanation' in finding &&
      typeof finding.explanation === 'string'
        ? finding.explanation
        : null,
    );
    if (explanations.length === 0 || explanations.some((item) => item === null)) return original;
    return {
      ...original,
      issueCode: run.errorCode,
      issue: explanations.join('\n'),
      candidateGenerationFailure: {
        code: run.errorCode,
        message: `正式剧本与导演调度存在冲突，本次未生成镜头候选。${explanations.join('\n')}`,
      },
      resultScope: '本次仅完成正式剧本与空间调度的来源检查，尚未生成镜头候选；没有修改正式作品。',
      reportingInstruction:
        '只用两三句中文转述来源中的矛盾和本次未生成候选。引用位置名称与动作原文即可；不要列内部编号、字段名或重新推算影响范围，不建议用户填写内部字段，不把来源检查说成镜头或影像质量检查。',
    };
  } catch {
    // Legacy or truncated errors remain visible; never discard the only diagnostic.
    return original;
  }
}

const reviewLabels: Record<string, string> = {
  source_fidelity: '剧情与对白',
  action_states: '动作连续性',
  spatial_eyeline: '位置与视线',
  props_looks: '道具与装造',
  timing: '时长安排',
};

function readableShotReview(raw: string): string | null {
  try {
    const data: unknown = JSON.parse(raw);
    if (!Array.isArray(data) || data.length === 0) return null;
    const lines: string[] = [];
    for (const value of data) {
      if (!value || typeof value !== 'object') return null;
      const item = value as Record<string, unknown>;
      if (
        typeof item.explanation !== 'string' ||
        !item.explanation.trim() ||
        typeof item.dimension !== 'string' ||
        !reviewLabels[item.dimension] ||
        !['blocking', 'uncertain'].includes(String(item.verdict)) ||
        !Array.isArray(item.evidence)
      )
        return null;
      const numbers: number[] = [];
      for (const evidence of item.evidence) {
        if (
          !evidence ||
          typeof evidence !== 'object' ||
          !Number.isSafeInteger(evidence.shotIndex) ||
          evidence.shotIndex < 0
        )
          return null;
        numbers.push(evidence.shotIndex + 1);
      }
      if (numbers.length === 0) return null;
      const location = [...new Set(numbers)]
        .sort((a, b) => a - b)
        .map((number) => `第${number}镜`)
        .join('、');
      // Only normalize diagnostic prose. Original source quotes stay in the durable review.
      const explanation = item.explanation.replace(
        /\bShot\s+(\d+)\b/giu,
        (_, index: string) => `第${Number(index) + 1}镜`,
      );
      lines.push(`${location}（${reviewLabels[item.dimension]}）：${explanation}`);
    }
    const shown = [...new Set(lines)];
    return (
      shown.slice(0, 3).join('\n') +
      (shown.length > 3 ? `\n另有 ${shown.length - 3} 项检查问题，完整诊断保留在任务记录中。` : '')
    );
  } catch {
    return null;
  }
}
