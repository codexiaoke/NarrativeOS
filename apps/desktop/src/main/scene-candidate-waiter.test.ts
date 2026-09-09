import { afterEach, expect, it, vi } from 'vitest';
import { waitForSceneCandidate } from './scene-candidate-waiter';

afterEach(() => vi.useRealTimers());
const initial = { activeRun: { runId: 'current-candidate', status: 'running' }, candidate: null };

it.each(['reviewable', 'failed', 'cancelled', 'interrupted'])(
  'returns exact %s candidate state without reading aggregate tasks',
  async (status) => {
    const final = {
      ...initial,
      activeRun: { ...initial.activeRun, status, errorMessage: 'actual source conflict' },
    };
    const read = vi.fn(async () => final);
    expect(
      await waitForSceneCandidate({ initial, read, signal: new AbortController().signal }),
    ).toEqual({ workspace: final, waitExpired: false });
    expect(read).toHaveBeenCalledTimes(1);
  },
);

it('rejects a different run even when it is a successful old candidate', async () => {
  await expect(
    waitForSceneCandidate({
      initial,
      read: async () => ({ ...initial, activeRun: { runId: 'old', status: 'reviewable' } }),
      signal: new AbortController().signal,
    }),
  ).rejects.toThrow('another task');
});

it('detaches an aborted waiter without cancelling the durable candidate run', async () => {
  const controller = new AbortController();
  const read = vi.fn(() => new Promise<typeof initial>(() => {}));
  const waiting = waitForSceneCandidate({ initial, read, signal: controller.signal });
  const assertion = expect(waiting).rejects.toThrow('stop');
  controller.abort(new Error('stop'));
  await assertion;
  expect(initial.activeRun.status).toBe('running');
});

it('returns a resumable running result at the wait deadline', async () => {
  vi.useFakeTimers();
  const read = vi.fn(async () => initial);
  const waiting = waitForSceneCandidate({
    initial,
    read,
    signal: new AbortController().signal,
    maximumWaitMilliseconds: 100,
  });
  await vi.advanceTimersByTimeAsync(100);
  expect(await waiting).toEqual({ workspace: initial, waitExpired: true });
  expect(read).toHaveBeenCalledTimes(1);
});
