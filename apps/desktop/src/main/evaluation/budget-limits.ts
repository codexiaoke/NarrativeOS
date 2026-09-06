import { z } from 'zod';

export const evaluationBudgetSchema = z.object({
  maxSeconds: z.number().int().min(1).max(3600).default(300),
  maxModelSteps: z.number().int().min(1).max(500).default(32),
  maxToolCalls: z.number().int().min(1).max(500).default(40),
});

export function evaluationBudgetFromEnvironment(environment: NodeJS.ProcessEnv) {
  return evaluationBudgetSchema.parse({
    ...(environment.NARRATIVEOS_EVAL_MAX_SECONDS !== undefined
      ? { maxSeconds: Number(environment.NARRATIVEOS_EVAL_MAX_SECONDS) }
      : {}),
    ...(environment.NARRATIVEOS_EVAL_MAX_MODEL_STEPS !== undefined
      ? { maxModelSteps: Number(environment.NARRATIVEOS_EVAL_MAX_MODEL_STEPS) }
      : {}),
    ...(environment.NARRATIVEOS_EVAL_MAX_TOOL_CALLS !== undefined
      ? { maxToolCalls: Number(environment.NARRATIVEOS_EVAL_MAX_TOOL_CALLS) }
      : {}),
  });
}
