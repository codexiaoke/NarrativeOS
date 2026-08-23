import type { ProjectSummary } from '@narrativeos/contracts';

export type ProjectWorkspacePhase = 'creating' | 'empty' | 'error' | 'loading' | 'ready';

export interface ProjectWorkspaceState {
  readonly currentProject?: ProjectSummary;
  readonly items: readonly ProjectSummary[];
  readonly phase: ProjectWorkspacePhase;
}
