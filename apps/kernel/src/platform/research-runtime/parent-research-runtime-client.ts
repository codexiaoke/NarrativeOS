import {
  researchRuntimeSearchResponseSchema,
  type ResearchRuntimeSearchRequest,
  type ResearchRuntimeSearchResponse,
} from '@narrativeos/contracts/internal';

import type { ResearchRuntimePort } from './research-runtime-port';

interface ParentPort {
  postMessage(message: unknown): void;
}

interface PendingRequest {
  readonly reject: (error: Error) => void;
  readonly resolve: (response: ResearchRuntimeSearchResponse) => void;
  readonly timeout: ReturnType<typeof setTimeout>;
}

export class ParentResearchRuntimeClient implements ResearchRuntimePort {
  readonly #pending = new Map<string, PendingRequest>();

  public constructor(private readonly port: ParentPort) {}

  public search(request: ResearchRuntimeSearchRequest): Promise<ResearchRuntimeSearchResponse> {
    return new Promise((resolve, reject) => {
      const timeout = setTimeout(() => {
        this.#pending.delete(request.requestId);
        reject(new Error('Research Runtime request timed out.'));
      }, 25_000);
      this.#pending.set(request.requestId, { reject, resolve, timeout });
      try {
        this.port.postMessage(request);
      } catch (error) {
        clearTimeout(timeout);
        this.#pending.delete(request.requestId);
        reject(error instanceof Error ? error : new Error('Research Runtime is unavailable.'));
      }
    });
  }

  public handleMessage(message: unknown): boolean {
    const response = researchRuntimeSearchResponseSchema.safeParse(message);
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
      pending.reject(new Error('Research Runtime client closed.'));
    }
    this.#pending.clear();
  }
}
