import type { ArtifactRecord, DirectingWorkspace, ShotWorkspace } from '@narrativeos/contracts';

export interface DirectingPlansReader {
  getWorkspace(input: {
    readonly projectId: string;
    readonly scriptSceneId: string | null;
  }): Promise<DirectingWorkspace>;
}

export interface ShotContractsReader {
  getWorkspace(input: {
    readonly projectId: string;
    readonly scriptSceneId: string | null;
  }): Promise<ShotWorkspace>;
}

export interface StoryboardArtifactReader {
  resolveActiveArtifactRef(projectId: string, artifactId: string): Promise<ArtifactRecord>;
}
