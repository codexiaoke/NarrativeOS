/** The orchestrator carries decisions and receipts; isolated creators need full source text. */
export function contextBudget(
  contextWindow: number,
  purpose: 'creation' | 'orchestration' = 'creation',
) {
  if (!Number.isSafeInteger(contextWindow) || contextWindow <= 0)
    throw new Error('Context window must be a positive integer.');
  const orchestration = purpose === 'orchestration';
  return {
    thresholdRatio: Math.min(0.8, (orchestration ? 24_576 : 65_536) / contextWindow),
    retainRatio: Math.min(0.16, (orchestration ? 4_096 : 12_288) / contextWindow),
    summaryMaxTokens: orchestration ? 4096 : 8192,
  };
}
