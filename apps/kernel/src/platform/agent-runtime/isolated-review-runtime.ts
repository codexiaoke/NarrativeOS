import { randomUUID } from 'node:crypto';
import type {
  AgentRuntimeExecuteRequest,
  AgentRuntimeExecuteResponse,
} from '@narrativeos/contracts/internal';
import type { AgentRuntimePort } from './agent-runtime-port';

/** Review sessions must never inherit the author's conversation, but cancel with their parent. */
export class IsolatedReviewRuntime {
  readonly #active = new Map<string, Set<string>>();
  constructor(private readonly runtime: AgentRuntimePort) {}

  async execute(
    parentRunId: string,
    request: AgentRuntimeExecuteRequest,
    onRun: (runId: string) => void,
  ): Promise<AgentRuntimeExecuteResponse> {
    const runId = randomUUID();
    const active = this.#active.get(parentRunId) ?? new Set<string>();
    this.#active.set(parentRunId, active);
    active.add(runId);
    try {
      onRun(runId);
      return await this.runtime.execute({ ...request, payload: { ...request.payload, runId } });
    } finally {
      active.delete(runId);
      if (active.size === 0) this.#active.delete(parentRunId);
    }
  }

  async cancel(parentRunId: string): Promise<void> {
    await Promise.allSettled(
      [...(this.#active.get(parentRunId) ?? [])].map((runId) => this.runtime.cancel(runId)),
    );
  }
}
