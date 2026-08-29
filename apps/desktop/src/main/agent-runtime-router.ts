import {
  AGENT_RUNTIME_CANCEL_OPERATION,
  AGENT_RUNTIME_EXECUTE_OPERATION,
  agentRuntimeCancelResponseSchema,
  agentRuntimeExecuteResponseSchema,
  agentRuntimeRequestSchema,
  agentRuntimeResponseSchema,
  type AgentRuntimeRequest,
  type AgentRuntimeResponse,
} from '@narrativeos/contracts/internal';

export type AgentRuntimeHandler = (request: AgentRuntimeRequest) => Promise<AgentRuntimeResponse>;

/** Validates and routes the Kernel child process' internal Agent Runtime protocol. */
export class AgentRuntimeRouter {
  #handler: AgentRuntimeHandler | undefined;

  public setHandler(handler: AgentRuntimeHandler | undefined): void {
    this.#handler = handler;
  }

  public async handle(input: unknown): Promise<AgentRuntimeResponse | undefined> {
    const parsed = agentRuntimeRequestSchema.safeParse(input);
    if (!parsed.success) return undefined;
    const request = parsed.data;
    if (this.#handler === undefined) return unavailableResponse(request);
    try {
      const response = agentRuntimeResponseSchema.parse(await this.#handler(request));
      if (response.requestId !== request.requestId || response.operation !== request.operation) {
        return unavailableResponse(request);
      }
      return response;
    } catch {
      return unavailableResponse(request);
    }
  }
}

function unavailableResponse(request: AgentRuntimeRequest): AgentRuntimeResponse {
  if (request.operation === AGENT_RUNTIME_CANCEL_OPERATION) {
    return agentRuntimeCancelResponseSchema.parse({
      ok: true,
      operation: AGENT_RUNTIME_CANCEL_OPERATION,
      requestId: request.requestId,
      result: { cancelled: false },
    });
  }
  return agentRuntimeExecuteResponseSchema.parse({
    error: {
      code: 'AGENT_RUNTIME_UNAVAILABLE',
      message: '结构化创作子 Agent 暂时不可用。',
    },
    ok: false,
    operation: AGENT_RUNTIME_EXECUTE_OPERATION,
    requestId: request.requestId,
  });
}
