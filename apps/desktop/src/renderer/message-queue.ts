import type { RuntimeEvent } from '@narrativeos/runtime-contracts';

export interface QueuedMessage {
  readonly id: string;
  readonly sessionId: string;
  readonly text: string;
}

type Dispatch = () => Promise<{ readonly runId: string } | undefined>;
type Terminal = Extract<RuntimeEvent, { type: 'run.completed' | 'run.cancelled' | 'run.failed' }>;
interface ActiveMessage {
  message: QueuedMessage;
  readonly earlyTerminals: Map<string, Terminal>;
  runId?: string;
  closed?: boolean;
}

/** One global FIFO: a turn ends on its run event, never on an intermediate idle status. */
export class MessageQueue {
  private pending: { message: QueuedMessage; dispatch: Dispatch }[] = [];
  private active: ActiveMessage | undefined;
  private readonly runningSessions = new Set<string>();
  private readonly listeners = new Set<() => void>();
  private snapshot: {
    readonly pending: readonly QueuedMessage[];
    readonly activeSessionId: string | null;
    readonly paused: boolean;
  } = { pending: [], activeSessionId: null, paused: false };

  readonly getSnapshot = () => this.snapshot;
  readonly subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  enqueue(message: QueuedMessage, dispatch: Dispatch): void {
    const startFresh = this.active === undefined && this.pending.length === 0;
    this.pending.push({ message, dispatch });
    this.publish(startFresh ? false : this.snapshot.paused);
    this.pump();
  }

  remove(id: string): void {
    this.pending = this.pending.filter((entry) => entry.message.id !== id);
    this.publish();
  }

  pause(): void {
    this.publish(true);
  }

  resume(): void {
    this.publish(false);
    this.pump();
  }

  isStaleEvent(event: RuntimeEvent): boolean {
    return (
      'runId' in event &&
      this.active?.message.sessionId === event.sessionId &&
      this.active.runId !== undefined &&
      this.active.runId !== event.runId
    );
  }

  observe(event: RuntimeEvent): void {
    if (event.type === 'session.isolated') {
      if (this.active?.message.sessionId === event.sourceSessionId) {
        this.runningSessions.delete(event.sourceSessionId);
        this.active.message = { ...this.active.message, sessionId: event.sessionId };
        this.publish();
      }
      return;
    }
    if (event.type === 'runtime.closed') {
      this.runningSessions.clear();
      if (this.active) this.active.closed = true;
      this.pause();
      if (this.active?.runId !== undefined) this.finish(this.active, true);
      return;
    }
    if (event.type === 'session.status') {
      if (event.status === 'running') this.runningSessions.add(event.sessionId);
      else this.runningSessions.delete(event.sessionId);
      this.pump();
      return;
    }
    if (
      event.type !== 'run.completed' &&
      event.type !== 'run.failed' &&
      event.type !== 'run.cancelled'
    )
      return;
    const active = this.active;
    if (active?.message.sessionId === event.sessionId) {
      if (active.runId === undefined) active.earlyTerminals.set(event.runId, event);
      else if (active.runId === event.runId) this.finish(active, event.type !== 'run.completed');
    } else {
      this.runningSessions.delete(event.sessionId);
      this.pump();
    }
  }

  private publish(paused = this.snapshot.paused): void {
    this.snapshot = {
      pending: this.pending.map((entry) => entry.message),
      activeSessionId: this.active?.message.sessionId ?? null,
      paused,
    };
    for (const listener of this.listeners) listener();
  }

  private pump(): void {
    if (this.active || this.snapshot.paused || this.runningSessions.size > 0) return;
    const next = this.pending.shift();
    if (!next) return;
    const active: ActiveMessage = { message: next.message, earlyTerminals: new Map() };
    this.active = active;
    this.publish();
    // Leave terminal event handlers time to finish the previous assistant message.
    void Promise.resolve()
      .then(next.dispatch)
      .then((accepted) => {
        if (accepted === undefined || active.closed) {
          this.finish(active, active.closed === true);
          return;
        }
        active.runId = accepted.runId;
        const terminal = active.earlyTerminals.get(accepted.runId);
        active.earlyTerminals.clear();
        if (terminal) this.finish(active, terminal.type !== 'run.completed');
      })
      .catch(() => this.finish(active, true));
  }

  private finish(active: ActiveMessage, pause: boolean): void {
    if (this.active !== active) return;
    this.runningSessions.delete(active.message.sessionId);
    this.active = undefined;
    this.publish(this.snapshot.paused || pause);
    this.pump();
  }
}
