/** Keep source evidence readable without asking the main Agent to remap internal indices. */
export function sceneCandidateIssue(
  run: { errorCode: string | null; errorMessage?: string | null | undefined } | null,
) {
  if (!run?.errorCode) return {};
  const original = { issueCode: run.errorCode, issue: run.errorMessage || run.errorCode };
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
      issueCode: run.errorCode,
      issue: explanations.join('\n'),
      resultScope: '本次仅完成正式剧本与空间调度的来源检查，尚未生成镜头候选；没有修改正式作品。',
      reportingInstruction:
        '只用两三句中文转述来源中的矛盾和本次未生成候选。引用位置名称与动作原文即可；不要列内部编号、字段名或重新推算影响范围，不建议用户填写内部字段，不把来源检查说成镜头或影像质量检查。',
    };
  } catch {
    // Legacy or truncated errors remain visible; never discard the only diagnostic.
    return original;
  }
}
