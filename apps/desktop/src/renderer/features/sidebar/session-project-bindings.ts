const STORAGE_KEY = 'narrativeos.ui.session-project-bindings';
const VERSION = 1;
const MAX_BINDINGS = 200;

interface StoredBindings {
  readonly bindings: Readonly<Record<string, string>>;
  readonly version: typeof VERSION;
}

type BindingStorage = Pick<Storage, 'getItem' | 'setItem'>;

export function readSessionProjectBinding(
  storage: Pick<Storage, 'getItem'>,
  sessionId: string,
): string | null {
  return readBindings(storage).bindings[sessionId] ?? null;
}

export function writeSessionProjectBinding(
  storage: BindingStorage,
  sessionId: string,
  projectId: string | null,
): void {
  try {
    const current = { ...readBindings(storage).bindings };
    delete current[sessionId];
    if (projectId !== null) current[sessionId] = projectId;
    const bindings = Object.fromEntries(Object.entries(current).slice(-MAX_BINDINGS));
    storage.setItem(
      STORAGE_KEY,
      JSON.stringify({ bindings, version: VERSION } satisfies StoredBindings),
    );
  } catch {
    // The in-memory grouping remains usable when renderer-local storage is unavailable.
  }
}

function readBindings(storage: Pick<Storage, 'getItem'>): StoredBindings {
  try {
    const raw = storage.getItem(STORAGE_KEY);
    if (raw === null) return { bindings: {}, version: VERSION };
    const parsed: unknown = JSON.parse(raw);
    if (!isRecord(parsed) || parsed.version !== VERSION || !isRecord(parsed.bindings)) {
      return { bindings: {}, version: VERSION };
    }
    const bindings = Object.fromEntries(
      Object.entries(parsed.bindings)
        .filter(
          (entry): entry is [string, string] =>
            entry[0].length > 0 && typeof entry[1] === 'string' && entry[1].length > 0,
        )
        .slice(-MAX_BINDINGS),
    );
    return { bindings, version: VERSION };
  } catch {
    return { bindings: {}, version: VERSION };
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
