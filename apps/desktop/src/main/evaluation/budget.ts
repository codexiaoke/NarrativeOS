import { randomUUID } from 'node:crypto';
import type { z } from 'zod';
import { agentRuntimeRequestSchema } from '@narrativeos/contracts/internal';
import type { DshRuntimeAdapter } from '@narrativeos/runtime-dsh';

import { evaluationBudgetSchema } from './budget-limits';

type EvaluationRuntime = Pick<
  DshRuntimeAdapter,
  'handleAgentRuntimeRequest' | 'sendMessage' | 'startSession' | 'cancel' | 'close'
>;
type StopReason = 'wall_time' | 'model_steps' | 'tool_calls' | 'interrupted';

/** Evaluation-only limits; saved work and local snapshots remain readable after stopping. */
export class EvaluationBudget {
  readonly limits: z.infer<typeof evaluationBudgetSchema>;
  #modelSteps = 0;
  #toolCalls = 0;
  #startedAt = Date.now();
  #stopped: { reason: StopReason; elapsedMs: number } | undefined;
  #runtime: EvaluationRuntime | undefined;
  #sessions = new Set<string>();
  #structuredRuns = new Set<string>();
  #timer: ReturnType<typeof setTimeout> | undefined;
  #stopping: Promise<unknown> | undefined;

  constructor(limits: z.input<typeof evaluationBudgetSchema> = {}) {
    this.limits = evaluationBudgetSchema.parse(limits);
  }

  get stopped() {
    return this.#stopped;
  }

  snapshot() {
    return {
      limits: this.limits,
      modelStepsStarted: this.#modelSteps,
      visibleToolCallsStarted: this.#toolCalls,
      stopped: this.#stopped,
    };
  }

  observeModelStep() {
    if (this.#stopped) return;
    this.#modelSteps++;
    if (this.#modelSteps >= this.limits.maxModelSteps) this.stop('model_steps');
  }

  observeToolCall() {
    if (this.#stopped) return;
    this.#toolCalls++;
    if (this.#toolCalls >= this.limits.maxToolCalls) this.stop('tool_calls');
  }

  assertAvailable() {
    if (this.#stopped) throw new Error(`Evaluation budget stopped: ${this.#stopped.reason}`);
  }

  stop(reason: StopReason) {
    if (this.#stopped) return;
    this.#stopped = { reason, elapsedMs: Date.now() - this.#startedAt };
    clearTimeout(this.#timer);
    const runtime = this.#runtime;
    if (!runtime) return;
    // cancel() drains atomic saves and emits the terminal events awaited by the
    // case runners. close() also settles planners and independent reviewers.
    this.#stopping = Promise.allSettled([
      ...[...this.#sessions].map((id) => runtime.cancel(id)),
      ...[...this.#structuredRuns].map((runId) =>
        runtime.handleAgentRuntimeRequest({
          operation: 'agent-runtime.cancel',
          requestId: randomUUID(),
          payload: { runId },
        }),
      ),
    ]).then(() => runtime.close());
    void this.#stopping.catch(() => undefined);
  }

  async dispose() {
    clearTimeout(this.#timer);
    await this.#stopping;
  }

  wrap(runtime: EvaluationRuntime): Omit<EvaluationRuntime, 'close'> {
    if (this.#runtime) throw new Error('Evaluation budget is already bound.');
    this.#runtime = runtime;
    this.#startedAt = Date.now();
    this.#timer = setTimeout(() => this.stop('wall_time'), this.limits.maxSeconds * 1000);
    this.#timer.unref();
    return {
      startSession: (...args) => {
        this.assertAvailable();
        const id = runtime.startSession(...args);
        this.#sessions.add(id);
        return id;
      },
      cancel: (...args) => runtime.cancel(...args),
      sendMessage: async (...args) => {
        this.assertAvailable();
        return runtime.sendMessage(...args);
      },
      handleAgentRuntimeRequest: async (input) => {
        const request = agentRuntimeRequestSchema.parse(input);
        if (request.operation === 'agent-runtime.cancel')
          return runtime.handleAgentRuntimeRequest(input);
        this.assertAvailable();
        this.#structuredRuns.add(request.payload.runId);
        try {
          return await runtime.handleAgentRuntimeRequest(input);
        } finally {
          this.#structuredRuns.delete(request.payload.runId);
        }
      },
    };
  }
}
