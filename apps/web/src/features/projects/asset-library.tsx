import { useEffect, useState } from 'react';
import { AssetLibraryReadOutputSchema, AssetLibraryReuseOutputSchema, type AssetLibraryReadOutput, type AssetLibraryReuseInput, type LibraryAsset } from '@narrativeos/contracts/library';
import { MediaReadOutputSchema } from '@narrativeos/contracts/media';
import { StudioReadOutputSchema } from '@narrativeos/contracts/studio';
import { ProductionReadOutputSchema, ProductionWriteOutputSchema, type ReferenceMediaReuseInput } from '@narrativeos/contracts/production';
import type { EntityRecord } from '@narrativeos/contracts/changes';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { api, ApiError } from '@/lib/api-client';
import { AssetSemanticSearchOutputSchema, type AssetSemanticSearchOutput } from '@narrativeos/contracts/library/semantics';
import { AssetDescription } from './asset-description';
const names = { character: '人物', prop: '道具', scene: '场景', storyboard: '分镜图', audio: '音频', video: '视频' };
const purposes: Record<string, string> = { face_closeup: '脸部近景', full_body: '全身', side_profile: '侧脸', expression: '表情', outfit: '服装', action_pose: '动作姿态' };
const message = (error: unknown) => error instanceof Error ? error.message : '暂时无法读取素材库。';
type Target = { ref: string; label: string; revision: string; kind: 'character' | 'studio' | 'reference'; stale: boolean };
type Choice = { asset: LibraryAsset; targets: Target[]; target: string; label: string; note: string };
type Pending = { kind: 'image'; input: AssetLibraryReuseInput } | { kind: 'reference'; input: ReferenceMediaReuseInput };
const isReference = (asset: LibraryAsset) => asset.collection === 'reference' || asset.collection === 'generated';
const mediaUrl = (row: LibraryAsset) => `${row.collection === 'character' ? '/api/media/files/' : row.collection === 'studio' ? '/api/studio/files/' : row.collection === 'reference' ? '/api/production/reference/' : '/api/production/video/'}${encodeURIComponent(row.collection === 'generated' ? row.candidateRef : row.assetRef)}?scopeRef=${encodeURIComponent(row.scopeRef)}`;
const newest = <T extends { version: number }>(rows: T[], ref: (row: T) => string) => [...new Set(rows.map(ref))].map(id => rows.filter(row => ref(row) === id).sort((a, b) => b.version - a.version)[0]!);

export function AssetLibrary({ scopeRef, entities, onChanged }: { scopeRef: string; entities: EntityRecord[]; onChanged(): void }) {
  const [opened, setOpened] = useState(false); const [kind, setKind] = useState('all'); const [query, setQuery] = useState(''); const [search, setSearch] = useState('');
  const [data, setData] = useState<AssetLibraryReadOutput | AssetSemanticSearchOutput>(); const [error, setError] = useState(''); const [busy, setBusy] = useState(false); const [refresh, setRefresh] = useState(0);
  const [searchMode, setSearchMode] = useState('text');
  const [choice, setChoice] = useState<Choice>(); const [pending, setPending] = useState<Pending>();
  useEffect(() => {
    if (!opened) return;
    const request = new AbortController(); setData(undefined); setError('');
    void read({}, request.signal)
      .then(value => { if (!request.signal.aborted) setData(value); }).catch(error => { if (!request.signal.aborted) setError(message(error)); });
    return () => request.abort();
  }, [kind, search, searchMode, opened, refresh]);
  async function read(page: { after?: string; catalogVersion?: string }, signal?: AbortSignal) {
    const input = { ...page, ...(kind === 'all' ? {} : { kind }), ...(search ? { query: search } : {}) };
    if (searchMode === 'concepts' && search) return api('/api/assets/library/search', { ...input, method: 'concepts', concepts: [...new Set(search.split(/[,，;；\n]+/).map(value => value.trim()).filter(Boolean))] }, AssetSemanticSearchOutputSchema, signal);
    return api('/api/assets/library/read', input, AssetLibraryReadOutputSchema, signal);
  }
  async function more() {
    if (!data?.nextCursor || busy) return; setBusy(true); setError('');
    try { const page = await read({ after: data.nextCursor, catalogVersion: data.catalogVersion }); setData({ ...page, assets: [...data.assets, ...page.assets] }); }
    catch (error) { setError(message(error)); } finally { setBusy(false); }
  }
  async function choose(asset: LibraryAsset) {
    if (busy || pending) return; setBusy(true); setError('');
    try {
      const targets: Target[] = [];
      if (asset.collection === 'character') {
        const people = entities.filter(row => row.payload.entityType === 'Character');
        const states = await Promise.all(people.map(person => api('/api/assets/context', { scopeRef, characterRef: person.entityRef }, MediaReadOutputSchema)));
        states.forEach((state, index) => { const person = people[index]!;
          for (const need of newest(state.requirements, row => row.requirementRef).filter(row => row.purpose === asset.purpose)) {
            const look = newest(state.looks, row => row.lookRef).find(row => row.lookRef === need.lookRef);
            targets.push({ ref: need.requirementRef, kind: 'character', revision: state.revision, label: `${person.payload.entityType === 'Character' ? person.payload.data.name : ''} · ${look?.name ?? '造型'} · ${purposes[need.purpose]}`, stale: state.requirementReviews.some(row => row.ref === need.requirementRef) });
          }
        });
      } else if (asset.collection === 'studio') {
        const state = await api('/api/studio/read', { scopeRef }, StudioReadOutputSchema);
        for (const subject of newest(state.subjects, row => row.subjectRef).filter(row => row.kind === asset.kind)) targets.push({ ref: subject.subjectRef, kind: 'studio', revision: state.revision, label: subject.name, stale: state.subjectReviews.some(row => row.ref === subject.subjectRef) });
      } else if (isReference(asset)) {
        const state = await api('/api/production/read', { scopeRef }, ProductionReadOutputSchema);
        targets.push({ ref: scopeRef, kind: 'reference', revision: state.revision, label: '当前作品音视频参考', stale: false });
      }
      setChoice({ asset, targets, target: isReference(asset) ? scopeRef : '', label: asset.title.slice(0, 200), note: '' });
    } catch (error) { setError(message(error)); } finally { setBusy(false); }
  }
  async function reuse() {
    if (!choice || busy) return;
    const target = choice.targets.find(row => row.ref === choice.target);
    if (!target || !choice.note.trim()) { setError('请选择目标用途并说明这份素材如何使用。'); return; }
    if (target.kind === 'reference' && !choice.label.trim()) { setError('请填写导入后的参考名称。'); return; }
    const base = { scopeRef, idempotencyKey: crypto.randomUUID(), sourceScopeRef: choice.asset.scopeRef, expectedSourceRevision: choice.asset.sourceStateRevision, note: choice.note.trim() };
    const imageBase = { ...base, sourceCollection: choice.asset.collection as 'character' | 'studio', sourceCandidateRef: choice.asset.candidateRef };
    const request: Pending = pending ?? (target.kind === 'reference' ? { kind: 'reference', input: { ...base, expectedProductionRevision: target.revision, sourceAssetRef: choice.asset.assetRef, sourceCollection: choice.asset.collection as 'reference' | 'generated', ...(choice.asset.collection === 'generated' ? { sourceJobRef: choice.asset.candidateRef } : {}), label: choice.label.trim() } }
      : { kind: 'image', input: target.kind === 'character' ? { ...imageBase, targetKind: 'character', requirementRef: target.ref, expectedMediaRevision: target.revision }
        : { ...imageBase, targetKind: 'studio', subjectRef: target.ref, expectedStudioRevision: target.revision } });
    setPending(request); setBusy(true); setError('');
    try { if (request.kind === 'reference') await api('/api/production/reference/reuse', request.input, ProductionWriteOutputSchema);
      else await api('/api/assets/library/reuse', request.input, AssetLibraryReuseOutputSchema); setPending(undefined); setChoice(undefined); onChanged(); }
    catch (error) { if (error instanceof ApiError && error.status >= 400 && error.status < 500) setPending(undefined); setError(message(error)); }
    finally { setBusy(false); }
  }
  const locked = busy || !!pending;
  return <details className="reader-disclosure" onToggle={event => setOpened(event.currentTarget.open)}><summary className="cursor-pointer font-medium">统一素材库 · 检索与跨作品复用</summary>
    <div className="mt-4 space-y-4"><p className="text-sm text-muted-foreground">搜索可读取的作品素材。图片按用途复用为候选；音视频导入为参考，再按工作流槽位选择。</p>
      <form className="flex flex-wrap gap-2" onSubmit={event => { event.preventDefault(); setSearch(query.trim()); }}><select aria-label="素材库类型" className="rounded-md border bg-background p-2 text-sm" value={kind} disabled={locked} onChange={event => setKind(event.target.value)}><option value="all">全部素材</option>{Object.entries(names).map(([value, name]) => <option key={value} value={value}>{name}</option>)}</select><select aria-label="素材检索方式" value={searchMode} disabled={locked} onChange={event => setSearchMode(event.target.value)} className="rounded-md border bg-background p-2 text-sm"><option value="text">文字检索</option><option value="concepts">概念检索</option></select><Input aria-label="搜索素材库" placeholder={searchMode === 'concepts' ? '哑光、动漫、温暖室内（逗号分隔）' : '作品、人物、地点或用途'} maxLength={200} value={query} disabled={locked} onChange={event => setQuery(event.target.value)} /><Button type="submit" disabled={locked}>检索</Button><Button type="button" variant="outline" disabled={locked} onClick={() => setRefresh(value => value + 1)}>刷新素材库</Button></form>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}{(!data || busy) && <p role="status" className="text-sm">正在读取或保存…</p>}
      {choice && <form aria-label={isReference(choice.asset) ? '复用音视频参考' : '复用图片'} className="space-y-3 rounded-md border p-3" onSubmit={event => { event.preventDefault(); void reuse(); }}><p className="font-medium">复用 {choice.asset.title} · 来源：{choice.asset.projectName}</p>
        {isReference(choice.asset) ? <label className="block text-sm">当前作品的参考名称<Input aria-label="复用参考名称" value={choice.label} disabled={locked} maxLength={200} onChange={event => setChoice({ ...choice, label: event.target.value })} /></label> : choice.targets.length ? <label className="block text-sm">当前作品的目标用途<select aria-label="复用目标用途" className="mt-1 w-full rounded-md border bg-background p-2" value={choice.target} disabled={locked} onChange={event => setChoice({ ...choice, target: event.target.value })}><option value="">请选择目标用途</option>{choice.targets.map(row => <option key={row.ref} value={row.ref} disabled={row.stale}>{row.label}{row.stale ? ' · 需复核' : ''}</option>)}</select></label> : <p className="text-sm">当前作品尚无匹配的图片需求或视觉设计，请先与创作客户端确定目标用途。</p>}
        <label className="block text-sm">使用说明<textarea aria-label="素材复用说明" className="mt-1 min-h-20 w-full rounded-md border bg-background p-2" value={choice.note} disabled={locked} maxLength={2000} onChange={event => setChoice({ ...choice, note: event.target.value })} /></label>
        {pending && !busy && <p className="text-sm">保存结果尚未确认，重试会核对同一次操作。</p>}
        <div className="flex gap-2"><Button size="sm" type="submit" disabled={busy || !choice.target || !choice.note.trim() || (isReference(choice.asset) && !choice.label.trim())}>{pending ? '重试保存' : isReference(choice.asset) ? '导入为当前作品参考' : '导入为当前作品候选'}</Button><Button size="sm" variant="outline" type="button" disabled={locked} onClick={() => setChoice(undefined)}>收起</Button></div></form>}
      {data && <>{'coverage' in data && <p className="text-xs text-muted-foreground">有语义索引{data.coverage.indexedAssets} / {data.coverage.totalAssets}份 · 可检索{data.coverage.searchableAssets}份 · 过期{data.coverage.staleIndexes}份 · 未建立索引{data.coverage.unindexedAssets}份。概念来自已保存的素材描述；自然语言意图可请创作Agent理解后检索。</p>}<p className="text-xs text-muted-foreground">已读取{data.assets.length} / {data.total}份素材</p><div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{data.assets.map(row => <article key={`${row.scopeRef}:${row.collection}:${row.candidateRef}`} className="space-y-2 rounded-md border p-3">
        {['character', 'studio'].includes(row.collection) ? <a href={mediaUrl(row)} target="_blank" rel="noopener noreferrer"><img src={mediaUrl(row)} alt={row.title} loading="lazy" className="h-44 w-full object-contain" /></a> : row.kind === 'audio' ? <audio controls preload="none" src={mediaUrl(row)} className="w-full" /> : <video controls preload="none" src={mediaUrl(row)} className="h-44 w-full" />}
        <h3 className="text-sm font-medium">{row.title}</h3>{row.semantics && <p className="text-xs">{row.semantics.description}{row.semantics.stale ? '（描述依据已变化，需重新核对）' : ''} · {row.semantics.concepts.join('、')}</p>}<AssetDescription asset={row} onChanged={() => setRefresh(value => value + 1)} /><p className="text-xs text-muted-foreground">{row.projectName} · {names[row.kind]} · {row.adopted ? '已采用' : '候选或参考'}</p><p className="line-clamp-2 text-xs">{purposes[row.purpose] ?? row.purpose}</p>{row.needsReview && <p className="text-xs text-amber-300">设定或用途已变化，需在来源作品复核。</p>}
        {row.collection === 'generated' && (row.mimeType !== 'video/mp4' || row.sizeBytes > 16 * 1024 * 1024) && <p className="text-xs text-muted-foreground">参考导入支持16MB以内 MP4，请先在外部剪辑后导入。</p>}
        {['character', 'studio', 'reference', 'generated'].includes(row.collection) && <Button size="sm" variant="outline" disabled={locked || row.needsReview || (row.collection === 'reference' && row.scopeRef === scopeRef) || (row.collection === 'generated' && (row.mimeType !== 'video/mp4' || row.sizeBytes > 16 * 1024 * 1024))} onClick={() => void choose(row)}>复用到当前作品</Button>}
      </article>)}</div>{!data.total && <p className="text-sm text-muted-foreground">没有匹配的素材。</p>}{data.nextCursor && <Button size="sm" variant="outline" disabled={locked} onClick={() => void more()}>继续加载素材</Button>}</>}
    </div></details>;
}
