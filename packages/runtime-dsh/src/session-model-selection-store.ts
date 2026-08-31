import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

import {
  runtimeModelSelectionSchema,
  runtimeSessionInputSchema,
  type RuntimeModelSelection,
} from '@narrativeos/runtime-contracts';

const STORE_DIRECTORY_NAME = 'session-model-selections-v1';

interface StoredSessionModelSelection {
  readonly selection: RuntimeModelSelection;
  readonly sessionId: string;
  readonly version: 1;
}

/** Persists NarrativeOS-owned session preferences without modifying DSH's official JSONL. */
export class DshSessionModelSelectionStore {
  readonly #root: string;

  public constructor(sessionRoot: string) {
    this.#root = join(dirname(sessionRoot), STORE_DIRECTORY_NAME);
  }

  public async load(sessionId: string): Promise<RuntimeModelSelection | undefined> {
    const { sessionId: validatedSessionId } = runtimeSessionInputSchema.parse({ sessionId });
    let serialized: string;
    try {
      serialized = await readFile(this.#path(validatedSessionId), 'utf8');
    } catch (error) {
      if (isMissing(error)) return undefined;
      throw error;
    }

    try {
      const record = JSON.parse(serialized) as Partial<StoredSessionModelSelection>;
      if (record.version !== 1 || record.sessionId !== validatedSessionId) return undefined;
      const selection = runtimeModelSelectionSchema.safeParse(record.selection);
      return selection.success ? selection.data : undefined;
    } catch {
      return undefined;
    }
  }

  public async save(sessionId: string, selection: RuntimeModelSelection): Promise<void> {
    const { sessionId: validatedSessionId } = runtimeSessionInputSchema.parse({ sessionId });
    const validated = runtimeModelSelectionSchema.parse(selection);
    await mkdir(this.#root, { mode: 0o700, recursive: true });
    const destination = this.#path(validatedSessionId);
    const temporary = join(this.#root, `.${validatedSessionId}.${randomUUID()}.tmp`);
    const record: StoredSessionModelSelection = {
      selection: validated,
      sessionId: validatedSessionId,
      version: 1,
    };
    try {
      await writeFile(temporary, `${JSON.stringify(record)}\n`, { flag: 'wx', mode: 0o600 });
      await rename(temporary, destination);
    } finally {
      await unlink(temporary).catch((error: unknown) => {
        if (!isMissing(error)) throw error;
      });
    }
  }

  #path(sessionId: string): string {
    return join(this.#root, `${sessionId}.json`);
  }
}

function isMissing(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { readonly code?: unknown }).code === 'ENOENT'
  );
}
