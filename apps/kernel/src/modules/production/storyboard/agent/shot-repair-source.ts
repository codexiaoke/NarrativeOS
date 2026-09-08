/** Full-candidate repairs inspect the new candidate; old shots stay archived as baseline evidence. */
export function fullShotRepairSource(sourcePrompt: string): string {
  const start = '<scene_context>';
  const end = '</scene_context>';
  if (!sourcePrompt.startsWith(start)) return sourcePrompt;
  const endIndex = sourcePrompt.indexOf(end);
  if (endIndex < 0) return sourcePrompt;
  try {
    const context: unknown = JSON.parse(sourcePrompt.slice(start.length, endIndex));
    if (context === null || typeof context !== 'object' || Array.isArray(context))
      return sourcePrompt;
    const current = { ...context } as Record<string, unknown>;
    delete current.currentShots;
    return `${start}${JSON.stringify(current)}${sourcePrompt.slice(endIndex)}`;
  } catch {
    return sourcePrompt;
  }
}
