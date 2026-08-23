import type { ProjectDetails, ProjectSummary } from '@narrativeos/contracts';

export type ProjectWorkspacePhase = 'creating' | 'empty' | 'error' | 'loading' | 'ready';

export interface ProjectWorkspaceState {
  readonly currentProject?: ProjectDetails;
  readonly items: readonly ProjectSummary[];
  readonly phase: ProjectWorkspacePhase;
}
