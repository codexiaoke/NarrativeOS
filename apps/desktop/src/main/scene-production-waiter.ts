import { setTimeout as delay } from 'node:timers/promises';

const DEFAULT_VISIBLE_WAIT_MILLISECONDS = 90_000;

/** Host-owned waiting that returns control to the visible Agent promptly.
 * Disconnecting a waiter never cancels the independently persisted production run. */
export async function waitForSceneProduction<
  Run extends { runId: string; version: number; status: string },
>(options: {
  initial: Run;
  read: () => Promise<Run>;
  signal: AbortSignal;
  maximumWaitMilliseconds?: number;
  pollMilliseconds?: number;
  onChange?: (run: Run) => void;
}): Promise<{ run: Run; waitExpired: boolean }> {
  const deadline =
    Date.now() + (options.maximumWaitMilliseconds ?? DEFAULT_VISIBLE_WAIT_MILLISECONDS);
  const terminal = new Set(['completed', 'failed', 'blocked', 'cancelled']);
  let run = options.initial;
  options.onChange?.(run);
  while (!terminal.has(run.status)) {
    options.signal.throwIfAborted();
    if (Date.now() >= deadline) return { run, waitExpired: true };
    const next = await abortable(options.read(), options.signal);
    if (next.runId !== options.initial.runId)
      throw new Error('Production waiter received another task.');
    if (next.version !== run.version) options.onChange?.(next);
    run = next;
    if (!terminal.has(run.status))
      await delay(
        Math.max(0, Math.min(options.pollMilliseconds ?? 2_000, deadline - Date.now())),
        undefined,
        { signal: options.signal },
      );
  }
  return { run, waitExpired: false };
}

function abortable<T>(pending: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const aborted = () => {
      reject(signal.reason ?? new DOMException('Waiting cancelled', 'AbortError'));
    };
    signal.addEventListener('abort', aborted, { once: true });
    pending.then(resolve, reject).finally(() => signal.removeEventListener('abort', aborted));
    if (signal.aborted) aborted();
  });
}
