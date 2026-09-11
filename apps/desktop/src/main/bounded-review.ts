import { ProjectAgentToolError } from './project-agent-query-service';

/** Stop waiting even if a provider does not acknowledge cancellation. */
export async function boundedReview<T>(
  run: (signal: AbortSignal) => Promise<T>,
  parent: AbortSignal,
  timeoutMs = 180_000,
): Promise<T> {
  const controller = new AbortController();
  const signal = AbortSignal.any([parent, controller.signal]);
  const timer = setTimeout(
    () =>
      controller.abort(
        new ProjectAgentToolError(
          'REVIEW_TIMEOUT',
          '质量审查超过等待时限，已停止等待。正式剧本保留，质量尚未确认；不要重新生成剧本。',
        ),
      ),
    timeoutMs,
  );
  timer.unref();
  let onAbort: () => void = () => {};
  try {
    signal.throwIfAborted();
    return await Promise.race([
      new Promise<never>((_, reject) => {
        onAbort = () => reject(signal.reason);
        signal.addEventListener('abort', onAbort, { once: true });
      }),
      run(signal),
    ]);
  } finally {
    clearTimeout(timer);
    signal.removeEventListener('abort', onAbort);
  }
}
