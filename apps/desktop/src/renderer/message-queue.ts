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

interface MessageQueueSnapshot {
  readonly pending: readonly QueuedMessage[];
  readonly activeSessionIds: readonly string[];
  readonly pausedSessionIds: readonly string[];
  readonly runtimePaused: boolean;
}

/** FIFO within each conversation; separate conversations can dispatch independently. */
export class MessageQueue {
  private pending: { message: QueuedMessage; dispatch: Dispatch }[] = [];
  private readonly activeBySession = new Map<string, ActiveMessage>();
  private readonly runningSessions = new Set<string>();
  private readonly pausedSessions = new Set<string>();
  private readonly listeners = new Set<() => void>();
  private runtimePaused = false;
  private snapshot: MessageQueueSnapshot = {
    pending: [],
    activeSessionIds: [],
    pausedSessionIds: [],
    runtimePaused: false,
  };

  readonly getSnapshot = () => this.snapshot;
  readonly subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  enqueue(message: QueuedMessage, dispatch: Dispatch): void {
    const startFresh =
      !this.activeBySession.has(message.sessionId) &&
      !this.pending.some((entry) => entry.message.sessionId === message.sessionId);
    if (startFresh) this.pausedSessions.delete(message.sessionId);
    this.pending.push({ message, dispatch });
    this.publish();
    this.pump();
  }

  remove(id: string): void {
    this.pending = this.pending.filter((entry) => entry.message.id !== id);
    this.publish();
  }

  pause(sessionId?: string): void {
    if (sessionId === undefined) this.runtimePaused = true;
    else this.pausedSessions.add(sessionId);
    this.publish();
  }

  resume(sessionId: string): void {
    this.runtimePaused = false;
    this.pausedSessions.delete(sessionId);
    this.publish();
    this.pump();
  }

  isStaleEvent(event: RuntimeEvent): boolean {
    if (!('runId' in event)) return false;
    const active = this.activeBySession.get(event.sessionId);
    return active !== undefined && active.runId !== undefined && active.runId !== event.runId;
  }

  observe(event: RuntimeEvent): void {
    if (event.type === 'session.isolated') {
      const active = this.activeBySession.get(event.sourceSessionId);
      if (active !== undefined) {
        this.activeBySession.delete(event.sourceSessionId);
        this.runningSessions.delete(event.sourceSessionId);
        active.message = { ...active.message, sessionId: event.sessionId };
        this.activeBySession.set(event.sessionId, active);
        this.publish();
        this.pump();
      }
      return;
    }
    if (event.type === 'runtime.closed') {
      this.runningSessions.clear();
      this.runtimePaused = true;
      const activeMessages = [...this.activeBySession.values()];
      for (const active of activeMessages) {
        active.closed = true;
        this.finish(active, true);
      }
      this.publish();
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
    const active = this.activeBySession.get(event.sessionId);
    if (active !== undefined) {
      if (active.runId === undefined) active.earlyTerminals.set(event.runId, event);
      else if (active.runId === event.runId) this.finish(active, event.type !== 'run.completed');
    } else {
      this.runningSessions.delete(event.sessionId);
      this.pump();
    }
  }

  private publish(): void {
    this.snapshot = {
      pending: this.pending.map((entry) => entry.message),
      activeSessionIds: [...this.activeBySession.keys()],
      pausedSessionIds: [...this.pausedSessions],
      runtimePaused: this.runtimePaused,
    };
    for (const listener of this.listeners) listener();
  }

  private pump(): void {
    if (this.runtimePaused) return;
    const blocked = new Set([
      ...this.activeBySession.keys(),
      ...this.runningSessions,
      ...this.pausedSessions,
    ]);
    const ready: { message: QueuedMessage; dispatch: Dispatch }[] = [];
    for (let index = 0; index < this.pending.length;) {
      const entry = this.pending[index];
      if (entry === undefined || blocked.has(entry.message.sessionId)) {
        index += 1;
        continue;
      }
      this.pending.splice(index, 1);
      blocked.add(entry.message.sessionId);
      ready.push(entry);
    }
    if (ready.length === 0) return;
    for (const next of ready) {
      const active: ActiveMessage = { message: next.message, earlyTerminals: new Map() };
      this.activeBySession.set(next.message.sessionId, active);
      this.dispatch(next.dispatch, active);
    }
    this.publish();
  }

  private dispatch(dispatch: Dispatch, active: ActiveMessage): void {
    // Leave terminal event handlers time to finish the previous assistant message.
    void Promise.resolve()
      .then(dispatch)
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
    const sessionId = active.message.sessionId;
    if (this.activeBySession.get(sessionId) !== active) return;
    this.runningSessions.delete(sessionId);
    this.activeBySession.delete(sessionId);
    if (pause) this.pausedSessions.add(sessionId);
    this.publish();
    this.pump();
  }
}
