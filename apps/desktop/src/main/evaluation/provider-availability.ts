import { agentRuntimeRequestSchema } from '@narrativeos/contracts/internal';
import { isAiCreditExhaustedRuntimeError, type DshRuntimeAdapter } from '@narrativeos/runtime-dsh';

type EvaluationRuntime = Pick<
  DshRuntimeAdapter,
  'handleAgentRuntimeRequest' | 'sendMessage' | 'startSession' | 'cancel'
>;

/** One evaluation process stops issuing paid requests after a confirmed credit failure. */
export class EvaluationProviderAvailability {
  failure:
    { code: 'AI_CREDIT_EXHAUSTED'; message: string; runId?: string; phase?: string } | undefined;

  observe(error: unknown, origin: { runId?: string; phase?: string } = {}) {
    if (this.failure || !isAiCreditExhaustedRuntimeError(error)) return;
    this.failure = {
      code: 'AI_CREDIT_EXHAUSTED',
      message: '当前模型服务余额不足，后续模型评测未执行；已完成的结果和正式稿保留。',
      ...origin,
    };
  }

  assertAvailable() {
    if (this.failure) throw new Error(`Evaluation stopped: ${this.failure.code}`);
  }

  wrap(runtime: EvaluationRuntime): EvaluationRuntime {
    return {
      startSession: (...args) => runtime.startSession(...args),
      // Cancellation and local snapshots must remain available after a credit failure.
      cancel: (...args) => runtime.cancel(...args),
      sendMessage: async (...args) => {
        this.assertAvailable();
        try {
          return await runtime.sendMessage(...args);
        } catch (error) {
          this.observe(error, { phase: 'send-message' });
          throw error;
        }
      },
      handleAgentRuntimeRequest: async (input) => {
        const request = agentRuntimeRequestSchema.parse(input);
        if (request.operation === 'agent-runtime.cancel')
          return runtime.handleAgentRuntimeRequest(input);
        this.assertAvailable();
        try {
          const response = await runtime.handleAgentRuntimeRequest(input);
          if (!response.ok && response.error.code === 'AI_CREDIT_EXHAUSTED')
            this.observe('insufficient_balance', {
              runId: request.payload.runId,
              phase: 'structured-response',
            });
          return response;
        } catch (error) {
          this.observe(error, { runId: request.payload.runId, phase: 'structured-request' });
          throw error;
        }
      },
    };
  }
}
