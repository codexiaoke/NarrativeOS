import path from 'node:path';

/** Explicit profiles let UI acceptance use a copy without recovering the user's live tasks. */
export function desktopUserDataRoot(appDataRoot: string, override?: string): string {
  if (override === undefined) return path.join(appDataRoot, 'NarrativeOS');
  if (!path.isAbsolute(override)) throw new Error('Desktop user data root must be absolute.');
  return path.normalize(override);
}
