import {
  AGENT_RUNTIME_CANCEL_OPERATION,
  agentRuntimeCancelRequestSchema,
  agentRuntimeResponseSchema,
  type AgentRuntimeExecuteRequest,
  type AgentRuntimeExecuteResponse,
  type AgentRuntimeRequest,
  type AgentRuntimeResponse,
} from '@narrativeos/contracts/internal';

import type { AgentRuntimePort } from './agent-runtime-port';

interface ParentPort {
  postMessage(message: unknown): void;
}

interface PendingRequest {
  readonly reject: (error: Error) => void;
  readonly resolve: (response: AgentRuntimeResponse) => void;
  readonly timeout: ReturnType<typeof setTimeout>;
}

const AGENT_EXECUTION_TIMEOUT_MILLISECONDS = 610_000;

class AgentRuntimeChannelError extends Error {
  public constructor(
    public readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

export class ParentAgentRuntimeClient implements AgentRuntimePort {
  readonly #pending = new Map<string, PendingRequest>();
  #closed = false;

  public constructor(private readonly port: ParentPort) {}

  public async execute(request: AgentRuntimeExecuteRequest): Promise<AgentRuntimeExecuteResponse> {
    try {
      const response = await this.#request(request, AGENT_EXECUTION_TIMEOUT_MILLISECONDS);
      if (response.operation !== request.operation)
        throw new AgentRuntimeChannelError(
          'AGENT_RUNTIME_RESPONSE_MISMATCH',
          '文字子任务通信返回了不匹配的操作。',
        );
      return response;
    } catch (error) {
      const failure =
        error instanceof AgentRuntimeChannelError
          ? error
          : new AgentRuntimeChannelError(
              'AGENT_RUNTIME_UNAVAILABLE',
              '文字子任务通信不可用，未收到候选结果。',
            );
      if (failure.code === 'AGENT_RUNTIME_TIMEOUT')
        void this.cancel(request.payload.runId).catch(() => undefined);
      return {
        ok: false,
        operation: request.operation,
        requestId: request.requestId,
        error: { code: failure.code, message: failure.message },
      };
    }
  }

  public cancel(runId: string): Promise<boolean> {
    const request = agentRuntimeCancelRequestSchema.parse({
      operation: AGENT_RUNTIME_CANCEL_OPERATION,
      payload: { runId },
      requestId: crypto.randomUUID(),
    });
    return this.#request(request, 5_000).then((response) => {
      if (response.operation !== AGENT_RUNTIME_CANCEL_OPERATION) return false;
      return response.result.cancelled;
    });
  }

  public handleMessage(message: unknown): boolean {
    const response = agentRuntimeResponseSchema.safeParse(message);
    if (!response.success) return false;
    const pending = this.#pending.get(response.data.requestId);
    if (pending === undefined) return true;
    clearTimeout(pending.timeout);
    this.#pending.delete(response.data.requestId);
    pending.resolve(response.data);
    return true;
  }

  public close(): void {
    this.#closed = true;
    for (const pending of this.#pending.values()) {
      clearTimeout(pending.timeout);
      pending.reject(
        new AgentRuntimeChannelError('AGENT_RUNTIME_CLOSED', '文字子任务通信因运行时关闭而中断。'),
      );
    }
    this.#pending.clear();
  }

  #request(
    request: AgentRuntimeRequest,
    timeoutMilliseconds: number,
  ): Promise<AgentRuntimeResponse> {
    if (this.#closed)
      return Promise.reject(
        new AgentRuntimeChannelError('AGENT_RUNTIME_CLOSED', '文字子任务通信已关闭。'),
      );
    return new Promise((resolve, reject) => {
      const timeout = setTimeout(() => {
        this.#pending.delete(request.requestId);
        reject(
          new AgentRuntimeChannelError(
            'AGENT_RUNTIME_TIMEOUT',
            '文字子任务未在宿主通信期限内返回，尚未取得可采用候选。',
          ),
        );
      }, timeoutMilliseconds);
      this.#pending.set(request.requestId, { reject, resolve, timeout });
      try {
        this.port.postMessage(request);
      } catch (error) {
        clearTimeout(timeout);
        this.#pending.delete(request.requestId);
        reject(error instanceof Error ? error : new Error('Agent Runtime is unavailable.'));
      }
    });
  }
}
