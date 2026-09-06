import { agentRuntimeRequestSchema } from '@narrativeos/contracts/internal';
import {
  isAiCreditExhaustedRuntimeError,
  isAiModelNotActivatedRuntimeError,
  type DshRuntimeAdapter,
} from '@narrativeos/runtime-dsh';

type EvaluationRuntime = Pick<
  DshRuntimeAdapter,
  'handleAgentRuntimeRequest' | 'sendMessage' | 'startSession' | 'cancel'
>;

/** Stop requests when provider access requires an account change, retaining completed work. */
export class EvaluationProviderAvailability {
  failure:
    | {
        code: 'AI_CREDIT_EXHAUSTED' | 'AI_MODEL_NOT_ACTIVATED';
        message: string;
        runId?: string;
        phase?: string;
      }
    | undefined;

  observe(error: unknown, origin: { runId?: string; phase?: string } = {}) {
    if (this.failure) return;
    const code = isAiCreditExhaustedRuntimeError(error)
      ? 'AI_CREDIT_EXHAUSTED'
      : isAiModelNotActivatedRuntimeError(error)
        ? 'AI_MODEL_NOT_ACTIVATED'
        : undefined;
    if (!code) return;
    this.failure = {
      code,
      message:
        code === 'AI_CREDIT_EXHAUSTED'
          ? '当前模型服务余额不足，后续模型评测未执行；已完成的结果和正式稿保留。'
          : '当前模型尚未开通，后续模型评测未执行；已完成的结果和正式稿保留。',
      ...origin,
    };
  }

  assertAvailable() {
    if (this.failure) throw new Error(`Evaluation stopped: ${this.failure.code}`);
  }

  wrap(runtime: EvaluationRuntime): EvaluationRuntime {
    return {
      startSession: (...args) => runtime.startSession(...args),
      // Cancellation and local snapshots remain available after a provider failure.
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
          if (!response.ok)
            this.observe(response.error.code, {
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
