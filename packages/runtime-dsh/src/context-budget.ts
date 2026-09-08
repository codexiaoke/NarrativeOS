/** Compact working history by a cost budget, independently of model capacity.
 * Keep smaller models' existing safety margins and leave enough room for the
 * tool catalog, a complete scene, and a useful recent tail after summarizing.
 */
export function contextBudget(contextWindow: number) {
  if (!Number.isSafeInteger(contextWindow) || contextWindow <= 0)
    throw new Error('Context window must be a positive integer.');
  return {
    thresholdRatio: Math.min(0.8, 65_536 / contextWindow),
    retainRatio: Math.min(0.16, 12_288 / contextWindow),
  };
}
