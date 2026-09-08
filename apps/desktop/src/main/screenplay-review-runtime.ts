import { randomUUID } from 'node:crypto';
import type { TextModelSettings } from '@narrativeos/contracts';
import {
  agentRuntimeExecuteRequestSchema,
  agentRuntimeExecuteResponseSchema,
} from '@narrativeos/contracts/internal';
import type { DshRuntimeAdapter } from '@narrativeos/runtime-dsh';

type ReviewRequest = {
  runId?: string;
  maxModelSteps?: number;
  systemPrompt: string;
  userPrompt: string;
  outputTool: {
    name: string;
    label: string;
    description: string;
    parameters: Record<string, unknown>;
  };
};

export async function executeStructuredTextTask(
  runtime: Pick<DshRuntimeAdapter, 'handleAgentRuntimeRequest'>,
  settings: TextModelSettings,
  request: ReviewRequest,
  signal?: AbortSignal,
) {
  const profile = settings.profiles.find((item) => item.id === settings.selection.providerId)!;
  const runId = request.runId ?? randomUUID();
  const cancel = () => {
    void runtime
      .handleAgentRuntimeRequest({
        operation: 'agent-runtime.cancel',
        requestId: randomUUID(),
        payload: { runId },
      })
      .catch(() => undefined);
  };
  signal?.throwIfAborted();
  signal?.addEventListener('abort', cancel, { once: true });
  try {
    const response = agentRuntimeExecuteResponseSchema.parse(
      await runtime.handleAgentRuntimeRequest(
        agentRuntimeExecuteRequestSchema.parse({
          operation: 'agent-runtime.execute',
          requestId: randomUUID(),
          payload: {
            ...request,
            runId,
            model: {
              baseUrl: profile.baseUrl,
              id: settings.selection.modelId,
              providerId: profile.id,
              reasoningEffort: settings.selection.reasoningEffort,
              authentication:
                profile.authentication.kind === 'api-key'
                  ? { kind: 'credential_ref', credentialRef: profile.authentication.credentialRef }
                  : { kind: 'none' },
            },
          },
        }),
      ),
    );
    if (!response.ok) throw new Error(`Structured task failed: ${response.error.code}`);
    if (response.result.stopReason !== 'completed')
      throw new Error(`Structured task stopped: ${response.result.stopReason}`);
    return response.result.output;
  } finally {
    signal?.removeEventListener('abort', cancel);
  }
}

export const executeScreenplayReview = executeStructuredTextTask;
