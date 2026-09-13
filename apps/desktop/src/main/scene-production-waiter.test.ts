import { afterEach, expect, it, vi } from 'vitest';
import { waitForSceneProduction } from './scene-production-waiter';

afterEach(() => vi.useRealTimers());
const initial = { runId: 'scene-task', version: 1, status: 'running' };

it('waits using host reads and returns the terminal task without further model requests', async () => {
  vi.useFakeTimers();
  const read = vi
    .fn()
    .mockResolvedValueOnce({ ...initial, version: 2 })
    .mockResolvedValueOnce({ ...initial, version: 3, status: 'completed' });
  const onChange = vi.fn();
  const waiting = waitForSceneProduction({
    initial,
    read,
    onChange,
    signal: new AbortController().signal,
  });
  await vi.advanceTimersByTimeAsync(2_000);
  await expect(waiting).resolves.toEqual({
    run: { ...initial, version: 3, status: 'completed' },
    waitExpired: false,
  });
  expect(read).toHaveBeenCalledTimes(2);
  expect(onChange.mock.calls.map(([run]) => run.status)).toEqual([
    'running',
    'running',
    'completed',
  ]);
});

it.each(['failed', 'blocked', 'cancelled'])(
  'preserves a %s result instead of reporting completion',
  async (status) => {
    const result = await waitForSceneProduction({
      initial,
      read: async () => ({ ...initial, status, version: 2 }),
      signal: new AbortController().signal,
    });
    expect(result.run.status).toBe(status);
    expect(result.waitExpired).toBe(false);
  },
);

it('returns the running checkpoint before the transport deadline without cancelling the task', async () => {
  vi.useFakeTimers();
  const read = vi.fn(async () => initial);
  const waiting = waitForSceneProduction({
    initial,
    read,
    maximumWaitMilliseconds: 100,
    signal: new AbortController().signal,
  });
  await vi.advanceTimersByTimeAsync(100);
  await expect(waiting).resolves.toEqual({ run: initial, waitExpired: true });
  expect(read).toHaveBeenCalledTimes(1);
});

it('returns a durable background task after the default visible wait', async () => {
  vi.useFakeTimers();
  const read = vi.fn(async () => initial);
  const waiting = waitForSceneProduction({
    initial,
    read,
    signal: new AbortController().signal,
  });
  await vi.advanceTimersByTimeAsync(90_000);
  await expect(waiting).resolves.toEqual({ run: initial, waitExpired: true });
  expect(read).toHaveBeenCalled();
});

it('detaches immediately on cancellation even while a kernel read is pending', async () => {
  const abort = new AbortController();
  const waiting = waitForSceneProduction({
    initial,
    read: () => new Promise<typeof initial>(() => undefined),
    signal: abort.signal,
  });
  const assertion = expect(waiting).rejects.toThrow('stop waiting');
  abort.abort(new Error('stop waiting'));
  await assertion;
});

it('does not adopt the result of a different run in the same scene', async () => {
  await expect(
    waitForSceneProduction({
      initial,
      read: async () => ({ ...initial, runId: 'other', status: 'completed' }),
      signal: new AbortController().signal,
    }),
  ).rejects.toThrow('another task');
});
