import { useEffect, useState } from 'react';
import { ProjectOpenSchema, type Project } from '@narrativeos/contracts/projects';
import { RecycleCatalogOutputSchema, RecycleReadOutputSchema, RecycleWriteOutputSchema, type RecycleCatalogInput, type RecycleKind, type RecycleItem, type RecycleRestoreInput, type RecycleDeleteInput } from '@narrativeos/contracts/recycle';
import type { Static } from '@narrativeos/contracts/common';
import { api } from '@/lib/api-client';
import { useWriteRecovery } from '@/lib/use-write-recovery';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { DeleteContent } from './delete-content';
import { recycleKinds, recycleLabel } from './labels';
type Catalog = Static<typeof RecycleCatalogOutputSchema>;
type Trash = Static<typeof RecycleReadOutputSchema>;
export function RecycleWorkspace({ projects, initialProjectRef, initialBranchRef, onChanged }: { projects: Project[]; initialProjectRef?: string; initialBranchRef?: string; onChanged(): Promise<void> }) {
  const [tab, setTab] = useState<'content' | 'trash'>('trash'), [projectRef, setProjectRef] = useState(initialProjectRef ?? ''), [scopeRef, setScopeRef] = useState('instance');
  const [branchRef, setBranchRef] = useState<string | undefined>(initialBranchRef);
  const [catalog, setCatalog] = useState<Catalog>(), [trash, setTrash] = useState<Trash>(), [kind, setKind] = useState(''), [query, setQuery] = useState(''), [search, setSearch] = useState('');
  const [selected, setSelected] = useState<RecycleItem[]>([]), [error, setError] = useState(''), [notice, setNotice] = useState(''), [busy, setBusy] = useState(false), [refresh, setRefresh] = useState(0);
  const recovery = useWriteRecovery<RecycleRestoreInput>('recycle-restore');
  const deletion = useWriteRecovery<RecycleDeleteInput>(`recycle-delete:${scopeRef}`);
  const locked = busy || recovery.busy || !!recovery.pending || deletion.busy || !!deletion.pending;
  useEffect(() => {
    const controller = new AbortController(); setCatalog(undefined); setSelected([]); setError('');
    if (tab === 'trash') {
      setTrash(undefined); void api('/api/recycle/read', {}, RecycleReadOutputSchema, controller.signal).then(setTrash).catch(error => { if (!controller.signal.aborted) setError(message(error)); });
    } else {
      setBusy(true);
      void (async () => {
        const scope = projectRef ? (await api('/api/projects/open', { projectRef, ...(branchRef ? { branchRef } : {}) }, ProjectOpenSchema, controller.signal)).scope.scopeRef : 'instance';
        if (controller.signal.aborted) return; setScopeRef(scope);
        const data = await api('/api/recycle/catalog', { scopeRef: scope, ...(kind ? { kind: kind as RecycleKind } : {}), ...(search ? { query: search } : {}), limit: 100 }, RecycleCatalogOutputSchema, controller.signal);
        if (!controller.signal.aborted) setCatalog(data);
      })().catch(error => { if (!controller.signal.aborted) setError(message(error)); }).finally(() => { if (!controller.signal.aborted) setBusy(false); });
    }
    return () => controller.abort();
  }, [tab, projectRef, branchRef, kind, search, refresh]);
  async function changed() { setSelected([]); setRefresh(value => value + 1); try { await onChanged(); } catch (error) { setError(`内容操作已完成，作品列表刷新失败：${message(error)}`); } }
  async function restore(entry: Trash['entries'][number]) {
    setError(''); setNotice('');
    try {
      const request = recovery.pending ?? { scopeRef: entry.scopeRef, trashRef: entry.trashRef, expectedCatalogVersion: (await api('/api/recycle/catalog', { scopeRef: entry.scopeRef }, RecycleCatalogOutputSchema)).catalogVersion, idempotencyKey: crypto.randomUUID() };
      await recovery.run(request, input => api('/api/recycle/restore', input, RecycleWriteOutputSchema)); setNotice('已恢复原内容及同组关联记录，后来的编辑保持不变。'); await changed();
    } catch (error) { setError(message(error)); }
  }
  async function retry() {
    if (!recovery.pending) return; setError('');
    try { await recovery.run(recovery.pending, input => api('/api/recycle/restore', input, RecycleWriteOutputSchema)); setNotice('已核对恢复结果。'); await changed(); } catch (error) { setError(message(error)); }
  }
  async function more() {
    setBusy(true); setError('');
    try {
      if (tab === 'trash' && trash?.nextCursor) { const page = await api('/api/recycle/read', { after: trash.nextCursor, catalogVersion: trash.catalogVersion }, RecycleReadOutputSchema); setTrash({ ...page, entries: [...trash.entries, ...page.entries] }); }
      else if (catalog?.nextCursor) { const input: RecycleCatalogInput = { scopeRef, after: catalog.nextCursor, catalogVersion: catalog.catalogVersion, limit: 100, ...(kind ? { kind: kind as RecycleKind } : {}), ...(search ? { query: search } : {}) };
        const page = await api('/api/recycle/catalog', input, RecycleCatalogOutputSchema); setCatalog({ ...page, items: [...catalog.items, ...page.items] }); }
    } catch (error) { setError(message(error)); } finally { setBusy(false); }
  }
  return <section className="space-y-5" aria-label="内容管理与回收站"><div className="view-heading"><div><h1>内容管理与回收站</h1><p className="view-description">清理不再需要的内容，并找回误删的剧本、分镜或素材。文件与历史保留，移入回收站不会释放磁盘空间。</p></div><Button variant="outline" disabled={locked} onClick={() => setRefresh(value => value + 1)}>刷新</Button></div>
    <div className="flex gap-2"><Button variant={tab === 'content' ? 'default' : 'outline'} disabled={locked} onClick={() => { setTab('content'); setError(''); }}>管理当前内容</Button><Button variant={tab === 'trash' ? 'default' : 'outline'} disabled={locked} onClick={() => { setBusy(false); setTab('trash'); }}>回收站</Button></div>
    {notice && <p role="status" className="status-info">{notice}</p>}{error && <p role="alert" className="status-error">{error}</p>}
    {recovery.pending && !recovery.busy && <Button variant="outline" onClick={() => void retry()}>核对并重试恢复</Button>}
    {tab === 'content' && <><form className="flex flex-wrap items-center gap-3" onSubmit={event => { event.preventDefault(); setSearch(query.trim()); }}><select aria-label="管理的作品" className="rounded border bg-background p-2" disabled={locked} value={projectRef} onChange={event => { setProjectRef(event.target.value); setBranchRef(undefined); }}><option value="">全局工作流与个人风格</option>{projects.map(row => <option value={row.projectRef} key={row.projectRef}>{row.name}</option>)}</select><select aria-label="内容类型" className="rounded border bg-background p-2" value={kind} disabled={locked} onChange={event => setKind(event.target.value)}><option value="">全部类型</option>{Object.entries(recycleKinds).filter(([value]) => !['claim', 'related_record'].includes(value)).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select><Input aria-label="搜索要管理的内容" placeholder="搜索标题" value={query} disabled={locked} onChange={event => setQuery(event.target.value)} /><Button type="submit" disabled={locked}>查找</Button></form>
      {catalog && <><div className="flex items-center gap-3"><p className="text-sm text-muted-foreground">已读取 {catalog.items.length} / {catalog.total} 项 · 已选 {selected.length} 项</p><DeleteContent scopeRef={scopeRef} targets={selected.map(({ kind, ref }) => ({ kind, ref }))} label="删除所选内容" onChanged={async () => { setTab('trash'); await changed(); }} /></div>
        <div className="grid gap-3 sm:grid-cols-2">{catalog.items.map(row => <label key={`${row.kind}:${row.ref}`} className="flex items-start gap-3 rounded-lg border p-4"><input type="checkbox" aria-label={`选择${row.title}`} disabled={locked || (!selected.some(item => item.ref === row.ref && item.kind === row.kind) && selected.length >= 100)} checked={selected.some(item => item.ref === row.ref && item.kind === row.kind)} onChange={event => setSelected(old => event.target.checked ? row.kind === 'project' ? [row] : [...old.filter(item => item.kind !== 'project'), row] : old.filter(item => item.ref !== row.ref || item.kind !== row.kind))} /><span><span className="text-xs text-muted-foreground">{recycleLabel(row)}</span><strong className="block">{row.title}</strong><span className="text-xs text-muted-foreground">{row.versions} 个保存版本</span></span></label>)}</div>{!catalog.total && <p>没有匹配的内容。</p>}</>}
    </>}
    {tab === 'trash' && trash && <><p className="text-sm text-muted-foreground">{trash.total} 组可恢复内容 · 有依赖时先恢复依赖；整部作品已删除时先恢复作品。</p>{trash.entries.map(entry => <article key={entry.trashRef} className="space-y-3 rounded-lg border p-4"><h2 className="font-medium">{entry.requested.map(target => entry.items.find(row => row.kind === target.kind && row.ref === target.ref)?.title ?? '已删除内容').join('、')}</h2><p className="text-sm text-muted-foreground">{entry.projectName ?? '全局库'} · {new Date(entry.deletedAt).toLocaleString('zh-CN')} · {entry.items.length} 项内容及关联记录</p><details><summary>查看这一组的内容</summary><ul className="mt-2 max-h-60 space-y-1 overflow-y-auto text-sm">{entry.items.map(row => <li key={`${row.kind}:${row.ref}`}>{recycleLabel(row)} · {row.title}</li>)}</ul></details><Button variant="outline" disabled={locked} onClick={() => void restore(entry)}>恢复这一组</Button></article>)}{!trash.entries.length && <p>回收站是空的。</p>}</>}
    {(busy || (tab === 'trash' ? !trash : !catalog)) && !error && <p role="status">正在读取…</p>}
    {(tab === 'trash' ? trash?.nextCursor : catalog?.nextCursor) && <Button variant="outline" disabled={locked} onClick={() => void more()}>继续加载</Button>}
  </section>;
}
const message = (error: unknown) => error instanceof Error ? error.message : '操作暂时无法完成。';
