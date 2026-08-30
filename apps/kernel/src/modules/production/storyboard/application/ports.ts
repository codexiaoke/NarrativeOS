import type { ArtifactRecord, DirectingWorkspace, ShotWorkspace } from '@narrativeos/contracts';

import type { SceneDirectingAgentContextSource } from '../../directing/application/directing-plans-service';

export interface DirectingPlansReader {
  getSceneDirectingAgentContext(
    projectId: string,
    scriptSceneId: string,
  ): Promise<SceneDirectingAgentContextSource>;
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
