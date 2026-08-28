const GENERIC_RUNTIME_ERROR = '本地 AI 服务启动失败，请重试；如果仍失败，请检查模型设置。';

export function presentRuntimeError(error: unknown): string {
  const raw = error instanceof Error ? error.message : typeof error === 'string' ? error : '';
  if (/credential_not_configured|no api key|missing.credential/iu.test(raw)) {
    return '请先配置 DeepSeek API Key。';
  }
  if (/unauthorized|forbidden|invalid.credential|\bauth\b/iu.test(raw)) {
    return 'DeepSeek API Key 无效，请重新配置。';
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
