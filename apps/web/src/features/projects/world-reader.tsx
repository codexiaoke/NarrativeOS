import { useState, type ReactNode } from 'react';
import type { EntityRecord } from '@narrativeos/contracts/changes';
import { Icon } from '@/components/ui/icon';
import { entityLabels, entityTitle } from './reader-model';
import { CharacterPortrait } from './character-portrait';

export function WorldReader({ scopeRef, entities, renderEntity }: { scopeRef: string; entities: EntityRecord[]; renderEntity(entity: EntityRecord): ReactNode }) {
  const [selectedRef, setSelectedRef] = useState(''), [query, setQuery] = useState('');
  const rows = entities.filter(row => entityTitle(row).toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()));
  const selected = rows.find(row => row.entityRef === selectedRef) ?? rows[0];
  return <div className="world-workspace"><aside className="world-directory" aria-label="设定目录"><label className="detail-search"><Icon name="search" /><input aria-label="搜索设定名称" placeholder="搜索人物、地点或设定" value={query} onChange={event => setQuery(event.target.value)} /></label><nav aria-label="选择设定">{rows.map(row => <button type="button" key={row.entityRef} aria-current={selected?.entityRef === row.entityRef ? 'page' : undefined} onClick={() => setSelectedRef(row.entityRef)}>{row.payload.entityType === 'Character' ? <CharacterPortrait key={`${scopeRef}:${row.entityRef}`} scopeRef={scopeRef} characterRef={row.entityRef} name={entityTitle(row)} /> : <span className="world-directory-mark"><Icon name={row.payload.entityType === 'Location' ? 'assets' : 'reading'} /></span>}<span><strong>{entityTitle(row)}</strong><small>{entityLabels[row.payload.entityType]}</small></span><Icon name="arrow" /></button>)}</nav>{!rows.length && <p className="detail-muted">没有匹配的设定。</p>}</aside><div className="world-detail" aria-label="设定详情">{selected ? renderEntity(selected) : <div className="workspace-empty"><Icon name="world" /><h2>人物与世界，逐渐清晰</h2><p>在 AI 客户端保存设定后，就能在这里阅读。</p></div>}</div></div>;
}
