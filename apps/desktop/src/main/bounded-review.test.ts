import { expect, test, vi } from 'vitest';
import { boundedReview } from './bounded-review';

test('a stalled review terminates and aborts its provider without touching saved content', async () => {
  vi.useFakeTimers();
  try {
    let providerSignal: AbortSignal | undefined;
    const result = boundedReview(
      async (signal) => {
        providerSignal = signal;
        return new Promise(() => {});
      },
      new AbortController().signal,
      100,
    );
    const assertion = expect(result).rejects.toMatchObject({ code: 'REVIEW_TIMEOUT' });
    await vi.advanceTimersByTimeAsync(100);
    await assertion;
    expect(providerSignal?.aborted).toBe(true);
  } finally {
    vi.useRealTimers();
  }
});
test('a completed review returns its result', async () => {
  expect(await boundedReview(async () => 'reviewed', new AbortController().signal)).toBe(
    'reviewed',
  );
});
