/** A newly inserted prerequisite invalidates completion markers for its dependants.
 * Saved work and prior receipts remain intact; replay must verify those phases again. */
export function completedWorkflowPrefix(
  phaseIds: readonly string[],
  completed: readonly string[],
): string[] {
  const known = new Set(completed);
  const firstMissing = phaseIds.findIndex((id) => !known.has(id));
  return phaseIds.slice(0, firstMissing < 0 ? phaseIds.length : firstMissing);
}
