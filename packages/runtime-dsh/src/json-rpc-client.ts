import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { createInterface } from 'node:readline';

import type { RuntimeCommandDescriptor } from '@narrativeos/runtime-contracts';

export interface DshLaunchSpec {
  readonly command: string;
  readonly args: readonly string[];
  readonly cwd: string;
  readonly env: NodeJS.ProcessEnv;
}

export interface DshNotification {
  readonly method: string;
  readonly params: Record<string, unknown>;
}

interface PendingRequest {
  readonly resolve: (value: unknown) => void;
  readonly reject: (error: Error) => void;
  readonly timeout: NodeJS.Timeout | undefined;
}

interface JsonRpcFrame {
  readonly id?: number | string;
  readonly method?: string;
  readonly params?: unknown;
  readonly result?: unknown;
  readonly error?: unknown;
}

const STDERR_TAIL_LINES = 120;

/** Owns one newline-delimited DSH SDK JSON-RPC child process. */
export class DshJsonRpcClient {
  readonly #launch: DshLaunchSpec;
  readonly #onNotification: (notification: DshNotification) => void;
  readonly #pending = new Map<number, PendingRequest>();
  readonly #stderrTail: string[] = [];
  #child: ChildProcessWithoutNullStreams | undefined;
  #requestId = 0;
  #closed = false;
  #closing = false;
  #closeReported = false;
  #exitPromise: Promise<void> = Promise.resolve();

  public constructor(
    launch: DshLaunchSpec,
    onNotification: (notification: DshNotification) => void,
  ) {
    this.#launch = launch;
    this.#onNotification = onNotification;
  }

  public async initialize(input: {
    readonly cwd: string;
    readonly provider: string;
    readonly model: string;
  }): Promise<void> {
    const result = await this.#request('initialize', input, 15_000);
    const serverInfo = asRecord(result)?.serverInfo;
    if (asRecord(serverInfo)?.name !== 'deepseek-harness-sdk-runtime') {
      throw new Error('DSH initialize returned an unknown runtime identity.');
    }
  }

  public async prompt(sessionId: string, text: string): Promise<string> {
    const result = await this.#request('session/prompt', {
      contentBlocks: [{ type: 'text', text }],
      sessionId,
    });
    return requiredMessageId(result, 'session/prompt');
  }

  public async cancel(sessionId: string): Promise<void> {
    await this.#request('session/cancel', { sessionId });
  }

  public async listCommands(sessionId: string): Promise<readonly RuntimeCommandDescriptor[]> {
    const result = await this.#request('session/commands/list', { sessionId });
    if (!Array.isArray(result)) throw new Error('DSH command list is invalid.');
    return result.map(commandDescriptor);
  }

  public async executeCommand(sessionId: string, line: string): Promise<void> {
    await this.#request('session/command/execute', { images: [], line, sessionId });
  }

  public async close(): Promise<void> {
    if (this.#closed) return this.#exitPromise;
    this.#closing = true;
    const child = this.#child;
    if (child === undefined) {
      this.#closed = true;
      return;
    }
    try {
      await this.#request('shutdown', {}, 1_000);
    } catch {
      // The disposal ladder below remains authoritative.
    }
    this.#closed = true;
    child.stdin.end();
    if (await exitsWithin(child, 2_000)) return;
    child.kill('SIGTERM');
    if (await exitsWithin(child, 2_000)) return;
    child.kill('SIGKILL');
    await exitsWithin(child, 2_000);
  }

  #request(method: string, params: object, timeoutMs?: number): Promise<unknown> {
    const child = this.#ensureStarted();
    const id = ++this.#requestId;
    return new Promise((resolve, reject) => {
      const timeout =
        timeoutMs === undefined
          ? undefined
          : setTimeout(() => {
              this.#pending.delete(id);
              reject(new Error(`DSH ${method} timed out after ${timeoutMs}ms.`));
            }, timeoutMs);
      timeout?.unref();
      this.#pending.set(id, { reject, resolve, timeout });
      child.stdin.write(`${JSON.stringify({ id, jsonrpc: '2.0', method, params })}\n`, (error) => {
        if (error === null || error === undefined) return;
        this.#rejectRequest(id, this.#transportError(`Unable to write DSH ${method}`, error));
      });
    });
  }

  #ensureStarted(): ChildProcessWithoutNullStreams {
    if (this.#closed) throw new Error('DSH Runtime is closed.');
    if (this.#child !== undefined) return this.#child;
    const child = spawn(this.#launch.command, [...this.#launch.args], {
      cwd: this.#launch.cwd,
      env: this.#launch.env,
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    this.#child = child;
    child.stdin.on('error', () => {});
    createInterface({ input: child.stdout }).on('line', (line) => this.#handleLine(line));

    let stderrBuffer = '';
    child.stderr.setEncoding('utf8');
    child.stderr.on('data', (chunk: string) => {
      stderrBuffer += chunk;
      const lines = stderrBuffer.split('\n');
      stderrBuffer = lines.pop() ?? '';
      this.#appendStderr(lines);
    });
    child.stderr.once('close', () => this.#appendStderr([stderrBuffer]));
    this.#exitPromise = new Promise((resolve) => {
      child.once('exit', (code, signal) => {
        const error = this.#transportError(
          `DSH Runtime exited (${code === null ? `signal ${String(signal)}` : `code ${code}`}).`,
        );
        this.#rejectAll(error);
        if (!this.#closing) this.#reportClosed(error);
        resolve();
      });
    });
    child.once('error', (error) => {
      const failure = this.#transportError('DSH Runtime failed to start.', error);
      this.#rejectAll(failure);
      if (!this.#closing) this.#reportClosed(failure);
    });
    return child;
  }

  #handleLine(line: string): void {
    if (line.trim().length === 0) return;
    let frame: JsonRpcFrame;
    try {
      frame = JSON.parse(line) as JsonRpcFrame;
    } catch (error) {
      this.#rejectAll(this.#transportError('DSH Runtime emitted invalid JSON-RPC.', error));
      return;
    }
    if (typeof frame.method === 'string') {
      const params = asRecord(frame.params);
      if (params !== undefined && frame.id === undefined) {
        this.#onNotification({ method: frame.method, params });
      }
      return;
    }
    if (typeof frame.id !== 'number') return;
    const pending = this.#pending.get(frame.id);
    if (pending === undefined) return;
    this.#pending.delete(frame.id);
    if (pending.timeout !== undefined) clearTimeout(pending.timeout);
    if (frame.error !== undefined) {
      const rpcError = asRecord(frame.error);
      const message =
        typeof rpcError?.message === 'string' ? rpcError.message : JSON.stringify(frame.error);
      pending.reject(new Error(`DSH JSON-RPC request failed: ${message}`));
      return;
    }
    pending.resolve(frame.result);
  }

  #rejectRequest(id: number, error: Error): void {
    const pending = this.#pending.get(id);
    if (pending === undefined) return;
    this.#pending.delete(id);
    if (pending.timeout !== undefined) clearTimeout(pending.timeout);
    pending.reject(error);
  }

  #rejectAll(error: Error): void {
    for (const id of [...this.#pending.keys()]) this.#rejectRequest(id, error);
  }

  #appendStderr(lines: readonly string[]): void {
    this.#stderrTail.push(...lines.filter((line) => line.trim().length > 0));
    if (this.#stderrTail.length > STDERR_TAIL_LINES) {
      this.#stderrTail.splice(0, this.#stderrTail.length - STDERR_TAIL_LINES);
    }
  }

  #transportError(message: string, cause?: unknown): Error {
    const detail =
      this.#stderrTail.length === 0 ? '' : `\nDSH stderr:\n${this.#stderrTail.join('\n')}`;
    return new Error(`${message}${detail}`, cause === undefined ? undefined : { cause });
  }

  #reportClosed(error: Error): void {
    if (this.#closeReported) return;
    this.#closeReported = true;
    this.#onNotification({ method: 'runtime.closed', params: { message: error.message } });
  }
}

export function asRecord(value: unknown): Record<string, unknown> | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

function requiredMessageId(value: unknown, operation: string): string {
  const messageId = asRecord(value)?.messageId;
  if (typeof messageId !== 'string' || messageId.length === 0) {
    throw new Error(`DSH ${operation} did not return a messageId.`);
  }
  return messageId;
}

function commandDescriptor(value: unknown): RuntimeCommandDescriptor {
  const record = asRecord(value);
  if (typeof record?.name !== 'string' || typeof record.description !== 'string') {
    throw new Error('DSH command descriptor is invalid.');
  }
  const input = asRecord(record.input);
  return {
    description: record.description,
    ...(typeof input?.hint === 'string'
      ? { input: { hint: input.hint, ...(input.images === true ? { images: true } : {}) } }
      : {}),
    name: record.name,
  };
}

function exitsWithin(child: ChildProcessWithoutNullStreams, timeoutMs: number): Promise<boolean> {
  if (child.exitCode !== null || child.signalCode !== null) return Promise.resolve(true);
  return new Promise((resolve) => {
    const onExit = (): void => {
      clearTimeout(timeout);
      resolve(true);
    };
    const timeout = setTimeout(() => {
      child.off('exit', onExit);
      resolve(false);
    }, timeoutMs);
    timeout.unref();
    child.once('exit', onExit);
  });
}
