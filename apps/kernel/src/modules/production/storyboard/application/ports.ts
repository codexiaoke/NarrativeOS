import type { DirectingWorkspace } from '@narrativeos/contracts';

export interface DirectingPlansReader {
  getWorkspace(input: {
    readonly projectId: string;
    readonly scriptSceneId: string | null;
  }): Promise<DirectingWorkspace>;
}
