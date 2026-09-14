const GENERIC_RUNTIME_ERROR = '本地 AI 服务启动失败，请重试；如果仍失败，请检查模型设置。';

export function isAiCreditExhaustedRuntimeError(error: unknown): boolean {
  const raw = error instanceof Error ? error.message : typeof error === 'string' ? error : '';
  return /\bAI_CREDIT_EXHAUSTED\b|\b402\b|insufficient[ _-]*(?:balance|credit|quota)|payment[ _-]*required|billing[ _-]*(?:limit|quota)|(?:余额|额度)(?:不足|耗尽|已用(?:尽|完))/iu.test(
    raw,
  );
}

export function isAiModelNotActivatedRuntimeError(error: unknown): boolean {
  const raw = error instanceof Error ? error.message : typeof error === 'string' ? error : '';
  return /\bAI_MODEL_NOT_ACTIVATED\b|\b(?:product|model) is not activated\b|当前模型尚未开通/iu.test(
    raw,
  );
}

export function presentRuntimeError(error: unknown): string {
  const raw = error instanceof Error ? error.message : typeof error === 'string' ? error : '';
  if (isAiModelNotActivatedRuntimeError(raw)) {
    return '当前模型尚未开通，请在模型服务控制台开通该模型，或切换已开通的模型。';
  }
  if (/credential_not_configured|no api key|missing.credential/iu.test(raw)) {
    return '请先配置当前模型服务的 API Key。';
  }
  if (/unauthorized|forbidden|invalid.credential|\bauth\b/iu.test(raw)) {
    return '当前模型服务的 API Key 无效，请重新配置。';
  }
  if (isAiCreditExhaustedRuntimeError(raw)) {
    return '当前模型服务余额不足，请充值或切换模型后重试。';
  }
  if (
    /DSH Runtime (?:exited|failed to start|is closed)|DSH initialize|invalid JSON-RPC|plugin tree failed/iu.test(
      raw,
    )
  ) {
    return GENERIC_RUNTIME_ERROR;
  }
  if (/fetch failed|ECONN|ENOTFOUND|network|socket|timed out/iu.test(raw)) {
    return '连接模型服务失败，请检查网络后重试。';
  }
  const firstLine = raw.split('\n', 1)[0]?.trim();
  if (firstLine === undefined || firstLine === '') return 'AI 执行失败，请重试。';
  if (!/[\u3400-\u9fff]/u.test(firstLine)) return 'AI 执行失败，请重试。';
  return firstLine.length <= 120 ? firstLine : `${firstLine.slice(0, 117)}…`;
}

export function presentNarrativeToolFailure(output: string): string {
  try {
    const parsed = JSON.parse(output.replace(/^Error:\s*/u, '').trim()) as {
      readonly code?: unknown;
      readonly message?: unknown;
    };
    const code = typeof parsed.code === 'string' ? parsed.code : '';
    const message = typeof parsed.message === 'string' ? parsed.message : '';
    if (code === 'QUALITY_NOT_ACCEPTED') {
      const exhausted = /(?:返修|修复).*(?:停止|上限|仍未)/u.test(message);
      const detail = exhausted ? presentQualityFailureDetail(message) : '';
      return exhausted
        ? `内容经过内部自动修复后仍未通过一致性检查，系统已保留候选${detail}`
        : '内容没有通过内部一致性检查，系统正在修正保留的候选';
    }
    if (code === 'INTERNAL_FORMAT_RETRY_EXHAUSTED')
      return '模型连续两次没有按要求返回可检查的数据，系统已停止格式校正以避免重复消耗，候选内容已经保留';
    if (code === 'TIMEOUT') return '模型在本轮时限内没有完成，系统已停止本次任务';
    if (
      ['AGENT_MODEL_STEP_BUDGET_EXCEEDED', 'AGENT_OUTPUT_REJECTED', 'AGENT_OUTPUT_LIMIT'].includes(
        code,
      )
    )
      return '模型没有按要求返回可检查的数据，系统已保留候选';
    if (code === 'NOT_FOUND' && message.includes('本集尚无故事线'))
      return '本集故事线还没有正式保存';
    if (code === 'SCOPE_REQUIRED' || code === 'SCOPE_CONFLICT')
      return '系统没有正确确定这次修改范围';
    return presentRuntimeError(message || code);
  } catch {
    if (/\bCONFLICT\b/iu.test(output)) return '正式数据在处理期间发生变化';
    if (/(?:schema|validation|invalid|required|must be)/iu.test(output))
      return '生成内容没有通过结构校验';
    return presentRuntimeError(output);
  }
}

function presentQualityFailureDetail(message: string): string {
  const separator = message.indexOf('：');
  if (separator < 0 || separator >= message.length - 1) return '';
  const detail = message
    .slice(separator + 1)
    .replaceAll(/事件[“"]?[a-z][a-z0-9_]*[”"]?的?/giu, '故事事件中的')
    .replaceAll(/action\[c\d+\]/giu, '行动')
    .replaceAll(/outcome\[c\d+\]/giu, '结果')
    .replaceAll(/\[c\d+\]/giu, '')
    .replaceAll(/\s+/gu, ' ')
    .trim();
  if (detail === '') return '';
  return `。具体问题：${detail.length <= 180 ? detail : `${detail.slice(0, 177)}…`}`;
}
