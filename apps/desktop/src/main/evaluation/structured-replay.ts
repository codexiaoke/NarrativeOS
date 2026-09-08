import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { TextModelSettings } from '@narrativeos/contracts';
import {
  agentRuntimeExecuteRequestSchema,
  agentRuntimeExecuteResponseSchema,
} from '@narrativeos/contracts/internal';
import type { DshRuntimeAdapter } from '@narrativeos/runtime-dsh';
import type { SeededOutputReplay } from './seeded-output-replay';

const replaySchema = z
  .object({
    parameters: z.record(z.string(), z.json()),
    rejectedCandidate: z.record(z.string(), z.unknown()).optional(),
    systemPrompt: z.string().min(1).max(100_000),
    userPrompt: z.string().min(1).max(300_000),
    outputToolName: z
      .string()
      .regex(/^submit_[a-z0-9_]+$/u)
      .default('submit_structured_replay'),
  })
  .strict();

/** A single isolated internal tool probe; it never adopts the returned content. */
export async function evaluateStructuredReplay(
  runtime: Pick<DshRuntimeAdapter, 'handleAgentRuntimeRequest'>,
  settings: TextModelSettings,
  input: unknown,
  seed?: Pick<SeededOutputReplay, 'prepare' | 'clear'>,
) {
  const replay = replaySchema.parse(input);
  const profile = settings.profiles.find((item) => item.id === settings.selection.providerId)!;
  const runId = randomUUID();
  const outputTool = {
    name: replay.outputToolName,
    label: '验证内部结构化工具',
    description: 'Submit the requested internal candidate for isolated evaluation only.',
    parameters: replay.parameters,
  };
  if (replay.rejectedCandidate && !seed) throw new Error('Seeded replay gateway required.');
  const seedFeedback = replay.rejectedCandidate
    ? await seed!.prepare(outputTool, replay.rejectedCandidate)
    : undefined;
  try {
    const response = agentRuntimeExecuteResponseSchema.parse(
      await runtime.handleAgentRuntimeRequest(
        agentRuntimeExecuteRequestSchema.parse({
          operation: 'agent-runtime.execute',
          requestId: randomUUID(),
          payload: {
            runId,
            maxModelSteps: 2,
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
            systemPrompt: replay.systemPrompt,
            userPrompt:
              replay.userPrompt +
              (seedFeedback
                ? `\n<actual_output_validation>${JSON.stringify(seedFeedback)}</actual_output_validation>\n宿主已提交并保留该候选。现在仅调用 submit_output_field_repair 按上述真实反馈补齐字段。`
                : ''),
            outputTool,
          },
        }),
      ),
    );
    return {
      runId,
      response,
      passed: response.ok && response.result.stopReason === 'completed',
      qualityVerified: false,
      formalProjectWrites: false,
      ...(seedFeedback ? { seedFeedback } : {}),
    };
  } finally {
    seed?.clear();
  }
}
