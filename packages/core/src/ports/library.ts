import type { LibraryState } from '@narrativeos/contracts/library/semantics';
export interface LibraryRepository {
  read(scopeRef: string): LibraryState | undefined;
  save(state: LibraryState, expectedRevision: string): void;
}
