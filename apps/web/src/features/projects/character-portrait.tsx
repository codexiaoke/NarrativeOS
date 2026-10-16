import { useEffect, useState } from 'react';
import { MediaReadOutputSchema } from '@narrativeos/contracts/media';
import { Icon } from '@/components/ui/icon';
import { libraryAssetUrl } from '@/components/media/library-asset-url';
import { api } from '@/lib/api-client';
import { characterPortrait } from './character-portrait-model';

export function CharacterPortrait({ scopeRef, characterRef, name }: { scopeRef: string; characterRef: string; name: string }) {
  const [portrait, setPortrait] = useState<ReturnType<typeof characterPortrait>>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const request = new AbortController();
    setPortrait(undefined); setFailed(false);
    void api('/api/assets/context', { scopeRef, characterRef, includePrompts: false }, MediaReadOutputSchema, request.signal)
      .then(data => { if (!request.signal.aborted) setPortrait(characterPortrait(data, characterRef)); })
      .catch(() => { /* A missing portrait must not block reading the character. */ });
    return () => request.abort();
  }, [scopeRef, characterRef]);
  return <span className="world-directory-mark" title={portrait && !failed ? `${portrait.adopted ? '已采用的图片' : '候选图片'}${portrait.needsReview ? ' · 素材需复核' : ''}` : undefined}>
    {portrait && !failed ? <img src={libraryAssetUrl({ collection: 'character', scopeRef, candidateRef: '', assetRef: portrait.asset.assetRef })} alt={`${name}的人物头像`} loading="lazy" decoding="async" onError={() => setFailed(true)} /> : <Icon name="world" />}
  </span>;
}
