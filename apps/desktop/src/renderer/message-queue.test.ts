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
  it('follows an isolated creation turn and keeps already queued messages in their original session', async () => {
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
    expect(queue.getSnapshot().activeSessionId).toBe('new-project');
    expect(queue.getSnapshot().pending[0]?.sessionId).toBe('session-a');
    queue.observe({ type: 'run.completed', sessionId: 'new-project', runId: 'create-run' });
    await flush();
    expect(dispatch).not.toHaveBeenCalled();
    accept({ runId: 'create-run' });
    await flush();
    expect(dispatch).toHaveBeenCalledOnce();
    expect(queue.getSnapshot().activeSessionId).toBe('session-a');
  });
  it('serializes rapid submissions across sessions and ignores intermediate idle and stale terminals', async () => {
    const { queue, dispatch } = setup();
    queue.enqueue(message('one'), dispatch);
    queue.enqueue(message('two', 'session-b'), dispatch);
    queue.enqueue(message('three'), dispatch);
    await flush();
    expect(dispatch).toHaveBeenCalledTimes(1);
    queue.observe({ type: 'session.status', sessionId: 'session-a', status: 'idle' });
    queue.observe({ type: 'run.completed', sessionId: 'session-a', runId: 'stale-run' });
    await flush();
    expect(dispatch).toHaveBeenCalledTimes(1);
    queue.observe({ type: 'run.completed', sessionId: 'session-a', runId: 'run-1' });
    await flush();
    expect(dispatch).toHaveBeenCalledTimes(2);
    expect(queue.getSnapshot().activeSessionId).toBe('session-b');
    queue.observe({ type: 'run.completed', sessionId: 'session-b', runId: 'run-2' });
    await flush();
    expect(dispatch).toHaveBeenCalledTimes(3);
    expect(queue.getSnapshot().activeSessionId).toBe('session-a');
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
    'preserves and pauses pending messages after %s',
    async (type) => {
      const { queue, dispatch } = setup();
      queue.enqueue(message('one'), dispatch);
      queue.enqueue(message('two'), dispatch);
      await flush();
      queue.observe({ type, sessionId: 'session-a', runId: 'run-1', message: 'failed' });
      await flush();
      expect(queue.getSnapshot().paused).toBe(true);
      expect(queue.getSnapshot().pending.map((item) => item.id)).toEqual(['two']);
      expect(dispatch).toHaveBeenCalledOnce();
      queue.resume();
      await flush();
      expect(dispatch).toHaveBeenCalledTimes(2);
    },
  );

  it('pauses after dispatch rejection and allows removal without sending', async () => {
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
    queue.resume();
    await flush();
    expect(dispatch).toHaveBeenCalledOnce();
  });

  it('allows a fresh send after a stopped queue has been emptied', async () => {
    const { queue, dispatch } = setup();
    queue.enqueue(message('one'), dispatch);
    queue.enqueue(message('two'), dispatch);
    await flush();
    queue.observe({ type: 'run.cancelled', sessionId: 'session-a', runId: 'run-1' });
    queue.remove('two');
    queue.enqueue(message('new-message'), dispatch);
    await flush();
    expect(dispatch).toHaveBeenCalledTimes(2);
    expect(queue.getSnapshot().paused).toBe(false);
  });

  it('advances after a slash command without waiting for a run event', async () => {
    const { queue, dispatch } = setup();
    queue.enqueue(message('/help'), async () => undefined);
    queue.enqueue(message('next'), dispatch);
    await flush();
    expect(dispatch).toHaveBeenCalledOnce();
  });

  it('does not restart the queue when stop races with normal completion', async () => {
    const { queue, dispatch } = setup();
    queue.enqueue(message('one'), dispatch);
    queue.enqueue(message('two'), dispatch);
    await flush();
    queue.pause();
    queue.observe({ type: 'run.completed', sessionId: 'session-a', runId: 'run-1' });
    await flush();
    expect(dispatch).toHaveBeenCalledOnce();
    expect(queue.getSnapshot().paused).toBe(true);
  });

  it('pauses on runtime shutdown and preserves the pending queue', async () => {
    const { queue, dispatch } = setup();
    queue.enqueue(message('one'), dispatch);
    queue.enqueue(message('two'), dispatch);
    await flush();
    queue.observe({ type: 'runtime.closed', message: 'closed' });
    expect(queue.getSnapshot()).toMatchObject({ paused: true, activeSessionId: null });
    expect(queue.getSnapshot().pending).toEqual([message('two')]);
  });
});
