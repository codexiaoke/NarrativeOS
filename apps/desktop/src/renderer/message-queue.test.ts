import { describe, expect, it, vi } from 'vitest';
import { MessageQueue } from './message-queue';

const flush = async () => {
  for (let i = 0; i < 10; i++) await Promise.resolve();
};
const message = (id: string, sessionId = 'session-a') => ({ id, sessionId, text: id });

function setup() {
  const queue = new MessageQueue();
  const dispatch = vi.fn(async () => ({ runId: `run-${dispatch.mock.calls.length}` }));
  return { queue, dispatch };
}

describe('MessageQueue', () => {
  it('runs separate conversations independently while preserving order within each conversation', async () => {
    const { queue, dispatch } = setup();
    queue.enqueue(message('a-one'), dispatch);
    queue.enqueue(message('a-two'), dispatch);
    queue.enqueue(message('b-one', 'session-b'), dispatch);
    queue.enqueue(message('b-two', 'session-b'), dispatch);
    await flush();

    expect(dispatch).toHaveBeenCalledTimes(2);
    expect(queue.getSnapshot().activeSessionIds).toEqual(['session-a', 'session-b']);
    expect(queue.getSnapshot().pending.map((item) => item.id)).toEqual(['a-two', 'b-two']);

    queue.observe({ type: 'session.status', sessionId: 'session-a', status: 'idle' });
    queue.observe({ type: 'run.completed', sessionId: 'session-a', runId: 'stale-run' });
    await flush();
    expect(dispatch).toHaveBeenCalledTimes(2);

    queue.observe({ type: 'run.completed', sessionId: 'session-a', runId: 'run-1' });
    await flush();
    expect(dispatch).toHaveBeenCalledTimes(3);
    expect(queue.getSnapshot().activeSessionIds).toEqual(['session-b', 'session-a']);
    expect(queue.getSnapshot().pending.map((item) => item.id)).toEqual(['b-two']);
  });

  it('does not let a runtime-reported running conversation block another conversation', async () => {
    const { queue, dispatch } = setup();
    queue.observe({ type: 'session.status', sessionId: 'session-a', status: 'running' });
    queue.enqueue(message('a-waits'), dispatch);
    queue.enqueue(message('b-starts', 'session-b'), dispatch);
    await flush();

    expect(dispatch).toHaveBeenCalledOnce();
    expect(queue.getSnapshot().activeSessionIds).toEqual(['session-b']);
    expect(queue.getSnapshot().pending).toEqual([message('a-waits')]);
  });

  it('follows an isolated creation turn while immediately releasing the source conversation', async () => {
    const { queue, dispatch } = setup();
    let accept!: (value: { runId: string }) => void;
    queue.enqueue(
      message('create'),
      () =>
        new Promise((resolve) => {
          accept = resolve;
        }),
    );
    queue.enqueue(message('old-project-followup'), dispatch);
    await flush();
    queue.observe({
      type: 'session.isolated',
      sourceSessionId: 'session-a',
      sessionId: 'new-project',
      runId: 'create-run',
    });
    await flush();

    expect(dispatch).toHaveBeenCalledOnce();
    expect(queue.getSnapshot().activeSessionIds).toEqual(['new-project', 'session-a']);
    queue.observe({ type: 'run.completed', sessionId: 'new-project', runId: 'create-run' });
    accept({ runId: 'create-run' });
    await flush();
    expect(queue.getSnapshot().activeSessionIds).toEqual(['session-a']);
  });

  it('waits for the acceptance response even if completion arrives first', async () => {
    const { queue, dispatch } = setup();
    let accept!: (value: { runId: string }) => void;
    queue.enqueue(
      message('one'),
      () =>
        new Promise((resolve) => {
          accept = resolve;
        }),
    );
    queue.enqueue(message('two'), dispatch);
    await flush();
    queue.observe({ type: 'run.completed', sessionId: 'session-a', runId: 'run-first' });
    await flush();
    expect(dispatch).not.toHaveBeenCalled();
    accept({ runId: 'run-first' });
    await flush();
    expect(dispatch).toHaveBeenCalledOnce();
  });

  it.each(['run.failed', 'run.cancelled'] as const)(
    'pauses only the failed conversation after %s',
    async (type) => {
      const { queue, dispatch } = setup();
      queue.enqueue(message('a-one'), dispatch);
      queue.enqueue(message('a-two'), dispatch);
      queue.enqueue(message('b-one', 'session-b'), dispatch);
      queue.enqueue(message('b-two', 'session-b'), dispatch);
      await flush();
      queue.observe({ type, sessionId: 'session-a', runId: 'run-1', message: 'failed' });
      queue.observe({ type: 'run.completed', sessionId: 'session-b', runId: 'run-2' });
      await flush();

      expect(queue.getSnapshot().pausedSessionIds).toEqual(['session-a']);
      expect(queue.getSnapshot().pending.map((item) => item.id)).toEqual(['a-two']);
      expect(dispatch).toHaveBeenCalledTimes(3);
      queue.resume('session-a');
      await flush();
      expect(dispatch).toHaveBeenCalledTimes(4);
    },
  );

  it('pauses one conversation after dispatch rejection and allows removal without sending', async () => {
    const { queue, dispatch } = setup();
    queue.enqueue(message('one'), async () => {
      throw new Error('offline');
    });
    queue.enqueue(message('two'), dispatch);
    queue.enqueue(message('three'), dispatch);
    await flush();
    queue.remove('two');
    expect(queue.getSnapshot().pending.map((item) => item.id)).toEqual(['three']);
    expect(dispatch).not.toHaveBeenCalled();
    queue.resume('session-a');
    await flush();
    expect(dispatch).toHaveBeenCalledOnce();
  });

  it('allows a fresh send after a stopped conversation queue has been emptied', async () => {
    const { queue, dispatch } = setup();
    queue.enqueue(message('one'), dispatch);
    queue.enqueue(message('two'), dispatch);
    await flush();
    queue.observe({ type: 'run.cancelled', sessionId: 'session-a', runId: 'run-1' });
    queue.remove('two');
    queue.enqueue(message('new-message'), dispatch);
    await flush();
    expect(dispatch).toHaveBeenCalledTimes(2);
    expect(queue.getSnapshot().pausedSessionIds).toEqual([]);
  });

  it('advances after a slash command without waiting for a run event', async () => {
    const { queue, dispatch } = setup();
    queue.enqueue(message('/help'), async () => undefined);
    queue.enqueue(message('next'), dispatch);
    await flush();
    expect(dispatch).toHaveBeenCalledOnce();
  });

  it('does not restart a stopped conversation when completion races with stop', async () => {
    const { queue, dispatch } = setup();
    queue.enqueue(message('one'), dispatch);
    queue.enqueue(message('two'), dispatch);
    await flush();
    queue.pause('session-a');
    queue.observe({ type: 'run.completed', sessionId: 'session-a', runId: 'run-1' });
    await flush();
    expect(dispatch).toHaveBeenCalledOnce();
    expect(queue.getSnapshot().pausedSessionIds).toEqual(['session-a']);
  });

  it('pauses on runtime shutdown and preserves every pending conversation', async () => {
    const { queue, dispatch } = setup();
    queue.enqueue(message('a-one'), dispatch);
    queue.enqueue(message('a-two'), dispatch);
    queue.enqueue(message('b-one', 'session-b'), dispatch);
    queue.enqueue(message('b-two', 'session-b'), dispatch);
    await flush();
    queue.observe({ type: 'runtime.closed', message: 'closed' });
    expect(queue.getSnapshot()).toMatchObject({ runtimePaused: true, activeSessionIds: [] });
    expect(queue.getSnapshot().pending).toEqual([message('a-two'), message('b-two', 'session-b')]);
  });
});
