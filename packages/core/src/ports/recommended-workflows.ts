import type { RecommendedWorkflowManifest, RecommendedWorkflowMapping } from '@narrativeos/contracts/production/recommended-workflows';

export interface RecommendedWorkflowBundle {
  manifest: RecommendedWorkflowManifest;
  apiJson: string;
  mappingJson: string;
  mapping: RecommendedWorkflowMapping;
}
export interface RecommendedWorkflowCatalog {
  list(): RecommendedWorkflowManifest[];
  get(presetRef: string, version: string): RecommendedWorkflowBundle | undefined;
}
