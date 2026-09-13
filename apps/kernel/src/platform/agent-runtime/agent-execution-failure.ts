const FALLBACK_DETAIL = '内部处理发生异常，系统将按当前阶段的自动恢复规则重试。';

/** Keep a bounded, credential-safe reason so durable recovery never degrades to an empty failure. */
export function agentExecutionFailureDetail(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error ?? '');
  const sanitized = message
    .replaceAll(/Bearer\s+[A-Za-z0-9._~-]+/giu, 'Bearer [redacted]')
    .replaceAll(/(api[_-]?key|authorization)\s*[:=]\s*[^\s,;]+/giu, '$1=[redacted]')
    .replaceAll(/[\u0000-\u001f\u007f]+/gu, ' ')
    .replaceAll(/\s+/gu, ' ')
    .trim();
  return (sanitized || FALLBACK_DETAIL).slice(0, 500);
}
