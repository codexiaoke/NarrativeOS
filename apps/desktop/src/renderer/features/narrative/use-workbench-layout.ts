import { useState } from 'react';

type WorkbenchKind = 'screenplay' | 'story';

interface WorkbenchLayoutOptions {
  readonly projectId: string;
  readonly workbench: WorkbenchKind;
}

interface WorkbenchLayoutState {
  readonly assistantOpen: boolean;
  readonly outlineOpen: boolean;
  readonly setAssistantOpen: (open: boolean) => void;
  readonly setOutlineOpen: (open: boolean) => void;
}

const STORAGE_PREFIX = 'narrativeos.workbench-layout';

export function useWorkbenchLayout({
  projectId,
  workbench,
}: WorkbenchLayoutOptions): WorkbenchLayoutState {
  const assistantKey = `${STORAGE_PREFIX}.${projectId}.${workbench}.assistant`;
  const outlineKey = `${STORAGE_PREFIX}.${projectId}.${workbench}.outline`;
  const [assistantOpen, setAssistantOpen] = useStoredBoolean(assistantKey, false);
  const [outlineOpen, setOutlineOpen] = useStoredBoolean(outlineKey, !isCompactOutlineViewport());

  return { assistantOpen, outlineOpen, setAssistantOpen, setOutlineOpen };
}

export function isCompactOutlineViewport(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(max-width: 840px)').matches
  );
}

function useStoredBoolean(
  key: string,
  fallback: boolean,
): readonly [boolean, (value: boolean) => void] {
  const [values, setValues] = useState<Readonly<Record<string, boolean>>>({});
  const value = values[key] ?? readStoredBoolean(key, fallback);

  return [
    value,
    (nextValue: boolean) => {
      setValues((current) => ({ ...current, [key]: nextValue }));
      try {
        window.localStorage.setItem(key, nextValue ? 'open' : 'closed');
      } catch {
        // UI preferences are best-effort and must never block the workbench.
      }
    },
  ];
}

function readStoredBoolean(key: string, fallback: boolean): boolean {
  try {
    const stored = window.localStorage.getItem(key);
    if (stored === 'open') return true;
    if (stored === 'closed') return false;
  } catch {
    // Sandboxed or restricted storage falls back to a deterministic layout.
  }
  return fallback;
}
