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
  const cancelStartedRun = vi.fn();
  const waiting = waitForSceneCandidate({
    initial,
    read,
    signal: new AbortController().signal,
    maximumWaitMilliseconds: 100,
    cancelStartedRun,
  });
  await vi.advanceTimersByTimeAsync(100);
  expect(await waiting).toEqual({ workspace: initial, waitExpired: true });
  expect(read).toHaveBeenCalledTimes(1);
  expect(cancelStartedRun).not.toHaveBeenCalled();
});

it.each(['prepared', 'running'])(
  'cancels the owned %s run and waits for acknowledgement',
  async (status) => {
    const controller = new AbortController();
    let acknowledge!: () => void;
    const cancelStartedRun = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          acknowledge = resolve;
        }),
    );
    const read = vi.fn(() => new Promise<typeof initial>(() => {}));
    const waiting = waitForSceneCandidate({
      initial: { ...initial, activeRun: { ...initial.activeRun, status } },
      read,
      signal: controller.signal,
      cancelStartedRun,
    });
    let settled = false;
    const assertion = expect(
      waiting.finally(() => {
        settled = true;
      }),
    ).rejects.toThrow('stop');
    controller.abort(new Error('stop'));
    await vi.waitFor(() =>
      expect(cancelStartedRun).toHaveBeenCalledExactlyOnceWith('current-candidate'),
    );
    expect(settled).toBe(false);
    acknowledge();
    await assertion;
  },
);

it('cancels a late start response when the user already stopped', async () => {
  const controller = new AbortController();
  controller.abort(new Error('stop'));
  const cancelStartedRun = vi.fn(async () => {});
  const read = vi.fn();
  await expect(
    waitForSceneCandidate({ initial, read, signal: controller.signal, cancelStartedRun }),
  ).rejects.toThrow('stop');
  expect(read).not.toHaveBeenCalled();
  expect(cancelStartedRun).toHaveBeenCalledExactlyOnceWith('current-candidate');
});

it.each(['reviewable', 'failed', 'cancelled', 'interrupted'])(
  'does not cancel an already %s start result',
  async (status) => {
    const controller = new AbortController();
    controller.abort();
    const cancelStartedRun = vi.fn();
    await waitForSceneCandidate({
      initial: { ...initial, activeRun: { ...initial.activeRun, status } },
      read: vi.fn(),
      signal: controller.signal,
      cancelStartedRun,
    });
    expect(cancelStartedRun).not.toHaveBeenCalled();
  },
);

it('does not cancel on a read failure without explicit abort', async () => {
  const cancelStartedRun = vi.fn();
  await expect(
    waitForSceneCandidate({
      initial,
      read: async () => {
        throw new Error('connection lost');
      },
      signal: new AbortController().signal,
      cancelStartedRun,
    }),
  ).rejects.toThrow('connection lost');
  expect(cancelStartedRun).not.toHaveBeenCalled();
});

it('surfaces a failed cancellation acknowledgement', async () => {
  const controller = new AbortController();
  controller.abort();
  await expect(
    waitForSceneCandidate({
      initial,
      read: vi.fn(),
      signal: controller.signal,
      cancelStartedRun: async () => {
        throw new Error('cancel unavailable');
      },
    }),
  ).rejects.toThrow('cancel unavailable');
});
