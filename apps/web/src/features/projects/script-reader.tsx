import { useState, type ReactNode } from 'react';
import type { EntityRecord } from '@narrativeos/contracts/changes';
import { entityTitle, scriptDirectory } from './reader-model';
import { Icon } from '@/components/ui/icon';

export function ScriptReader({ entities, renderEntity }: { entities: EntityRecord[]; renderEntity(entity: EntityRecord): ReactNode }) {
  const [episodeRef, setEpisodeRef] = useState('all');
  const [sceneRef, setSceneRef] = useState('');
  const [query, setQuery] = useState('');
  const { episodes, scenes } = scriptDirectory(entities, episodeRef, query);
  const selected = scenes.find(scene => scene.entityRef === sceneRef) ?? scenes[0];
  return <div className="script-workspace">
    <aside className="script-directory" aria-label="剧本目录">
      <div className="script-directory-heading"><Icon name="reading" /><h2>剧本目录</h2><span>{scenes.length} 场</span></div>
      <label className="sr-only" htmlFor="reader-episode">选择分集</label><select id="reader-episode" value={episodeRef} onChange={event => setEpisodeRef(event.target.value)}><option value="all">全部分集</option>{episodes.map(episode => <option key={episode.entityRef} value={episode.entityRef}>{episode.payload.entityType === 'Episode' ? `第 ${episode.payload.data.number} 集 · ` : ''}{entityTitle(episode)}</option>)}<option value="unassigned">未分集</option></select>
      <input aria-label="搜索场次标题" placeholder="搜索场次" value={query} onChange={event => setQuery(event.target.value)} />
      <nav aria-label="选择阅读场次">{scenes.map(scene => <button type="button" key={scene.entityRef} aria-current={selected?.entityRef === scene.entityRef ? 'page' : undefined} onClick={() => setSceneRef(scene.entityRef)}><span>{scene.payload.entityType === 'Scene' && scene.payload.data.orderInEpisode != null ? String(scene.payload.data.orderInEpisode).padStart(2, '0') : '—'}</span><strong>{entityTitle(scene)}</strong></button>)}</nav>
      {!scenes.length && <p className="text-sm text-muted-foreground">{query ? '没有匹配的场次。' : '这里还没有保存场次。'}</p>}
    </aside>
    <div className="script-page" aria-label="剧本正文">{selected ? renderEntity(selected) : <div className="workspace-empty"><Icon name="reading" /><h2>故事从这里展开</h2><p>在 AI 客户端讨论并保存场次后，就能在这里阅读正文。</p></div>}</div>
  </div>;
}
