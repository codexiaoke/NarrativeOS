import { useState } from 'react';
import type { EntityRecord } from '@narrativeos/contracts/changes';
import { Icon } from '@/components/ui/icon';
import { CharacterAssets } from './character-assets';
import { CharacterPortrait } from './character-portrait';
import { entityTitle } from './reader-model';
import { AssetReferenceGuide } from './asset-reference-guide';

export function CharacterAssetBrowser({ scopeRef, characters, selectedRef, onSelect }: {
  scopeRef: string; characters: EntityRecord[]; selectedRef: string; onSelect(ref: string): void;
}) {
  const [query, setQuery] = useState('');
  const selected = characters.find(row => row.entityRef === selectedRef) ?? characters[0];
  const visible = characters.filter(row => entityTitle(row).toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()));
  return <><AssetReferenceGuide kind="character" /><div className="asset-browser">
    <aside className="asset-directory" aria-label="人物素材目录">
      <div className="asset-directory-heading"><h2>人物</h2><span>{characters.length}</span></div>
      <label className="detail-search"><Icon name="search" /><input aria-label="搜索素材人物" placeholder="搜索人物" value={query} onChange={event => setQuery(event.target.value)} /></label>
      <nav className="asset-directory-list" aria-label="切换素材人物">{visible.map(person => <button type="button" key={person.entityRef} title={entityTitle(person)} aria-label={`查看${entityTitle(person)}的素材`} aria-current={selected?.entityRef === person.entityRef ? 'page' : undefined} onClick={() => onSelect(person.entityRef)}>
        <CharacterPortrait scopeRef={scopeRef} characterRef={person.entityRef} name={entityTitle(person)} />
        <span><strong>{entityTitle(person)}</strong><small>造型与图片</small></span>
      </button>)}</nav>
      {!visible.length && <p className="detail-muted">没有匹配的人物。</p>}
    </aside>
    <div className="asset-browser-content">{selected ? <CharacterAssets key={selected.entityRef} scopeRef={scopeRef} characterRef={selected.entityRef} characterName={entityTitle(selected)} /> : <div className="workspace-empty"><Icon name="assets" /><h2>还没有人物素材</h2><p>保存人物与造型后，可在这里导入、比较和采用图片。</p></div>}</div>
  </div></>;
}
