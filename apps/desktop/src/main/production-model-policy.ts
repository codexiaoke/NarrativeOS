/** Bound internal structured scene authoring independently from visible chat thinking. */
export function productionReasoningEffort<T extends string>(
  modelId: string,
  requested: T,
  supported: readonly string[],
): T | 'medium' {
  // Real scene acceptance exhausted 32K output tokens before submitting with V4 Flash high.
  return modelId === 'deepseek-v4-flash' && requested === 'high' && supported.includes('medium')
    ? 'medium'
    : requested;
}
