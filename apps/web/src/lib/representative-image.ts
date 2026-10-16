import { useEffect, useState } from 'react';
import { AssetLibraryReadOutputSchema, type LibraryAsset } from '@narrativeos/contracts/library';
import { api } from './api-client';

type Scope = { projectRef: string; scopeRef?: never } | { scopeRef: string; projectRef?: never };

// A presentation preview never changes a cover, candidate, or adoption record.
export async function readRepresentativeImage(scope: Scope, signal?: AbortSignal): Promise<LibraryAsset | undefined> {
  const scenes = await api('/api/assets/library/read', { ...scope, kind: 'scene', collections: ['studio'], limit: 20 }, AssetLibraryReadOutputSchema, signal);
  const scene = scenes.assets.find(asset => asset.adopted) ?? scenes.assets[0];
  if (scene) return scene;
  const result = await api('/api/assets/library/read', { ...scope, collections: ['character', 'studio'], limit: 20 }, AssetLibraryReadOutputSchema, signal);
  const images = result.assets.filter(asset => asset.mimeType.startsWith('image/'));
  return images.find(asset => asset.adopted) ?? images[0];
}

export function useRepresentativeImage(scopeRef: string | undefined) {
  const [asset, setAsset] = useState<LibraryAsset>();
  useEffect(() => {
    setAsset(undefined);
    if (!scopeRef) return;
    const request = new AbortController();
    void readRepresentativeImage({ scopeRef }, request.signal).then(value => { if (!request.signal.aborted) setAsset(value); }).catch(() => { /* Preview failure does not block the workspace. */ });
    return () => request.abort();
  }, [scopeRef]);
  return asset;
}
