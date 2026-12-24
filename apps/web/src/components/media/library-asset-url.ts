import type { LibraryAsset } from '@narrativeos/contracts/library';

export function libraryAssetUrl(asset: Pick<LibraryAsset, 'collection' | 'candidateRef' | 'assetRef' | 'scopeRef'>): string {
  const root = { character: '/api/media/files/', studio: '/api/studio/files/', reference: '/api/production/reference/', generated: '/api/production/video/' }[asset.collection];
  return `${root}${encodeURIComponent(asset.collection === 'generated' ? asset.candidateRef : asset.assetRef)}?scopeRef=${encodeURIComponent(asset.scopeRef)}`;
}
