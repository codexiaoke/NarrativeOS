import type { StudioState } from '@narrativeos/contracts/studio';

export interface StudioRepository {
  read(scopeRef: string): StudioState | undefined;
  save(state: StudioState, expectedRevision: string): void;
}
