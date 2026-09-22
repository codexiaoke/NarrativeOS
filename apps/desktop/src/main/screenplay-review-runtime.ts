import { randomUUID } from 'node:crypto';
import type { TextModelSettings } from '@narrativeos/contracts';
import {
  agentRuntimeExecuteRequestSchema,
  agentRuntimeExecuteResponseSchema,
} from '@narrativeos/contracts/internal';
import {
  minimaxModelWireContract,
  prepareDeepSeekProfile,
  type DshRuntimeAdapter,
} from '@narrativeos/runtime-dsh';
import { ProjectAgentToolError } from './project-agent-query-service';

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

const REVIEW_OUTPUT_TOOLS = new Set([
  'submit_creation_review',
  'submit_screenplay_fact_review',
  'submit_focused_fact_check',
  'submit_screenplay_constraint_batch',
  'submit_fact_conflict_verification',
  'submit_editorial_review',
]);

export async function executeStructuredTextTask(
  runtime: Pick<DshRuntimeAdapter, 'handleAgentRuntimeRequest'>,
  settings: TextModelSettings,
  request: ReviewRequest,
  signal?: AbortSignal,
) {
  const profile = prepareDeepSeekProfile(
    settings.profiles.find((item) => item.id === settings.selection.providerId)!,
  );
  const selectedEffort = settings.selection.reasoningEffort;
  const supportedEfforts = profile.models?.find(
    (model) => model.id === settings.selection.modelId,
  )?.reasoningEfforts;
  const isReview = REVIEW_OUTPUT_TOOLS.has(request.outputTool.name);
  const isOfficialMiniMaxM3 =
    minimaxModelWireContract(profile, settings.selection.modelId, 'off') !== undefined;
  // Semantic verification normally uses the provider's lowest reasoning tier.
  // MiniMax M3 adaptive thinking can consume the whole structured-output window
  // before calling the required tool, so every isolated structured task uses off.
  const reasoningEffort =
    isOfficialMiniMaxM3 && supportedEfforts?.includes('off')
      ? 'off'
      : isReview && ['medium', 'high', 'xhigh', 'max'].includes(selectedEffort)
        ? supportedEfforts?.includes('low')
          ? 'low'
          : selectedEffort
        : selectedEffort;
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
    let response: ReturnType<typeof agentRuntimeExecuteResponseSchema.parse> | undefined;
    for (let attempt = 0; attempt < 2; attempt += 1) {
      signal?.throwIfAborted();
      response = agentRuntimeExecuteResponseSchema.parse(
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
                reasoningEffort,
                authentication:
                  profile.authentication.kind === 'api-key'
                    ? {
                        kind: 'credential_ref',
                        credentialRef: profile.authentication.credentialRef,
                      }
                    : { kind: 'none' },
              },
            },
          }),
        ),
      );
      if (response.ok || response.error.code !== 'AGENT_RUNTIME_FAILED' || attempt === 1) break;
    }
    if (response === undefined) throw new Error('Structured text task did not start.');
    if (!response.ok)
      throw new ProjectAgentToolError(
        response.error.code,
        response.error.code === 'AGENT_OUTPUT_LIMIT'
          ? '内部输出被模型额度截断，已停止重复思考；候选保留，未自动重新生成。'
          : response.error.code === 'AGENT_OUTPUT_REJECTED'
            ? '内部创作或审读输出未通过结构校验，已达到本次修正上限；不是网络故障，请勿重复生成。'
            : response.error.code === 'AGENT_RUNTIME_FAILED'
              ? '内部模型连续两次没有返回可用内容，本次未保存；请稍后直接重试当前创作步骤。'
              : `内部文字任务失败：${response.error.code}。请核对任务记录，不自动重跑。`,
      );
    if (response.result.stopReason !== 'completed')
      throw new ProjectAgentToolError(
        'INTERNAL_CREATION_STOPPED',
        `内部文字任务已停止：${response.result.stopReason}。未确认完成，不自动重跑。`,
      );
    return response.result.output;
  } finally {
    signal?.removeEventListener('abort', cancel);
  }
}

export const executeScreenplayReview = executeStructuredTextTask;
