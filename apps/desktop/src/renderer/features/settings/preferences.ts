export type ComposerSubmitShortcut = 'enter' | 'mod-enter';

const COMPOSER_PREFERENCES_KEY = 'narrativeos.ui.composer-preferences';

interface StoredComposerPreferences {
  readonly submitShortcut: ComposerSubmitShortcut;
  readonly version: 1;
}

export function readComposerSubmitShortcut(
  storage: Pick<Storage, 'getItem'>,
): ComposerSubmitShortcut {
  try {
    const raw = storage.getItem(COMPOSER_PREFERENCES_KEY);
    if (raw === null) return 'enter';
    const value: unknown = JSON.parse(raw);
    if (
      typeof value === 'object' &&
      value !== null &&
      'version' in value &&
      value.version === 1 &&
      'submitShortcut' in value &&
      (value.submitShortcut === 'enter' || value.submitShortcut === 'mod-enter')
    ) {
      return value.submitShortcut;
    }
  } catch {
    // Ignore malformed or unavailable renderer-local preferences.
  }
  return 'enter';
}

export function writeComposerSubmitShortcut(
  storage: Pick<Storage, 'setItem'>,
  submitShortcut: ComposerSubmitShortcut,
): void {
  const value: StoredComposerPreferences = { submitShortcut, version: 1 };
  try {
    storage.setItem(COMPOSER_PREFERENCES_KEY, JSON.stringify(value));
  } catch {
    // The in-memory setting still applies when local storage is unavailable.
  }
}
