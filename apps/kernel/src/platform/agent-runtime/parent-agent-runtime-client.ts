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

export class ParentAgentRuntimeClient implements AgentRuntimePort {
  readonly #pending = new Map<string, PendingRequest>();

  public constructor(private readonly port: ParentPort) {}

  public execute(request: AgentRuntimeExecuteRequest): Promise<AgentRuntimeExecuteResponse> {
    return this.#request(request, AGENT_EXECUTION_TIMEOUT_MILLISECONDS).then((response) => {
      if (response.operation !== request.operation)
        throw new Error('Agent Runtime response mismatch.');
      return response;
    });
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
    for (const pending of this.#pending.values()) {
      clearTimeout(pending.timeout);
      pending.reject(new Error('Agent Runtime client closed.'));
    }
    this.#pending.clear();
  }

  #request(
    request: AgentRuntimeRequest,
    timeoutMilliseconds: number,
  ): Promise<AgentRuntimeResponse> {
    return new Promise((resolve, reject) => {
      const timeout = setTimeout(() => {
        this.#pending.delete(request.requestId);
        reject(new Error('Agent Runtime request timed out.'));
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
