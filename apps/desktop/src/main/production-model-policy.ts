/** Bound internal structured scene authoring independently from visible chat thinking. */
export function productionReasoningEffort<T extends string>(
  modelId: string,
  requested: T,
  supported: readonly string[],
): T | 'off' {
  // Real scene acceptance exhausted 32K output tokens with DeepSeek high/medium
  // and MiniMax M3 high before either model submitted the structured candidate.
  // Structured production still passes through the existing domain quality checks.
  return ['deepseek-v4-flash', 'MiniMax-M3'].includes(modelId) &&
    requested !== 'off' &&
    supported.includes('off')
    ? 'off'
    : requested;
}
