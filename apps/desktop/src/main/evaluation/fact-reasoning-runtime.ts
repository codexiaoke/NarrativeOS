import type { TextModelSettings } from '@narrativeos/contracts';
import { agentRuntimeRequestSchema } from '@narrativeos/contracts/internal';
import type { DshRuntimeAdapter } from '@narrativeos/runtime-dsh';

type ReviewRuntime = Pick<DshRuntimeAdapter, 'handleAgentRuntimeRequest'>;
type ReasoningEffort = TextModelSettings['selection']['reasoningEffort'];

const factualOutputs = new Set([
  'submit_screenplay_fact_review',
  'submit_focused_fact_check',
  'submit_fact_conflict_verification',
]);

/** Evaluation-only ablation; production settings and literary readers stay intact. */
export function withFactReasoning(
  runtime: ReviewRuntime,
  reasoningEffort?: ReasoningEffort,
): ReviewRuntime {
  return {
    handleAgentRuntimeRequest(input) {
      const request = agentRuntimeRequestSchema.parse(input);
      if (
        reasoningEffort === undefined ||
        request.operation !== 'agent-runtime.execute' ||
        !factualOutputs.has(request.payload.outputTool.name)
      )
        return runtime.handleAgentRuntimeRequest(input);
      return runtime.handleAgentRuntimeRequest({
        ...request,
        payload: {
          ...request.payload,
          model: { ...request.payload.model, reasoningEffort },
        },
      });
    },
  };
}
