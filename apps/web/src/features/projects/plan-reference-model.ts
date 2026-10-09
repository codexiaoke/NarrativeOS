import type { ProductionReadOutput } from '@narrativeos/contracts/production';
import type { LibraryAsset } from '@narrativeos/contracts/library';
type Plan = ProductionReadOutput['plans'][number];
export function boundImageMetadata(reference: Plan['references'][number], assets: readonly LibraryAsset[]): LibraryAsset | undefined {
  return assets.find(asset => asset.collection === reference.source && asset.candidateRef === reference.candidateRef && asset.assetRef === reference.assetRef && asset.sha256 === reference.sha256);
}
export function referenceImageUrl(scopeRef: string, reference: Plan['references'][number]): string {
  return `/api/${reference.source === 'character' ? 'media' : 'studio'}/files/${encodeURIComponent(reference.assetRef)}?scopeRef=${encodeURIComponent(scopeRef)}`;
}
