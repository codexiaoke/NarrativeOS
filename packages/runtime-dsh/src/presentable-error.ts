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
