/** Bound internal structured scene authoring independently from visible chat thinking. */
export function productionReasoningEffort<T extends string>(
  modelId: string,
  requested: T,
  supported: readonly string[],
): T | 'off' {
  // Real scene acceptance exhausted 32K output tokens with both high and medium.
  // Structured production still passes through the existing domain quality checks.
  return modelId === 'deepseek-v4-flash' && requested !== 'off' && supported.includes('off')
    ? 'off'
    : requested;
}
