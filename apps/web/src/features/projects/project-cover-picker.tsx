import { useEffect, useRef, useState } from 'react';
import { Dialog } from 'radix-ui';
import { ProjectCoverStateSchema, ProjectCoverWriteOutputSchema, type ProjectCoverState,
  type ProjectCoverSetInput, type ProjectCoverImportInput } from '@narrativeos/contracts/projects';
import { AssetLibraryReadOutputSchema, type AssetLibraryReadOutput, type LibraryAsset } from '@narrativeos/contracts/library';
import { api } from '@/lib/api-client';
import { projectCoverUrl, type CoverChange } from '@/lib/project-cover';
import { useWriteRecovery } from '@/lib/use-write-recovery';
import { isWriteRejection, UNCONFIRMED_WRITE_MESSAGE } from '@/lib/write-recovery';
import { libraryAssetUrl } from '@/components/media/library-asset-url';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { ImageFilePicker } from '@/components/ui/image-file-picker';
import { Icon } from '@/components/ui/icon';

type Pending = { path: '/api/projects/cover/set'; input: ProjectCoverSetInput } | { path: '/api/projects/cover/import'; input: ProjectCoverImportInput };
type Choice = { kind: 'file'; file: File } | { kind: 'asset'; asset: LibraryAsset };
const message = (error: unknown) => error instanceof Error ? error.message : '暂时无法设置封面。';
function fileBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => typeof reader.result === 'string' ? resolve(reader.result.slice(reader.result.indexOf(',') + 1)) : reject(new Error('无法读取图片。'));
    reader.onerror = () => reject(new Error('无法读取图片。'));
    reader.readAsDataURL(file);
  });
}
export function ProjectCoverPicker({ projectRef, hasCover, onChange }: { projectRef: string; hasCover: boolean; onChange(change: CoverChange): void }) {
  const [open, setOpen] = useState(false);
  const [data, setData] = useState<ProjectCoverState>();
  const [library, setLibrary] = useState<AssetLibraryReadOutput>();
  const [query, setQuery] = useState('');
  const [choice, setChoice] = useState<Choice>();
  const [filePreview, setFilePreview] = useState('');
  const [error, setError] = useState(''), [libraryError, setLibraryError] = useState('');
  const [refresh, setRefresh] = useState(0), [paging, setPaging] = useState(false), [preparing, setPreparing] = useState(false);
  const pagingRequest = useRef<AbortController | undefined>(undefined);
  const recovery = useWriteRecovery<Pending>(`project-cover:${projectRef}`);
  const busy = preparing || recovery.busy, locked = busy || !!recovery.pending;
  useEffect(() => {
    if (!open) return;
    const request = new AbortController(); setData(undefined); setError(''); setChoice(undefined);
    void api('/api/projects/cover/read', { projectRef }, ProjectCoverStateSchema, request.signal)
      .then(value => { if (!request.signal.aborted) { setData(value); onChange(value); } })
      .catch(e => { if (!request.signal.aborted) setError(message(e)); });
    return () => request.abort();
  }, [open, projectRef, refresh, onChange]);
  useEffect(() => {
    if (!open) return;
    const request = new AbortController(); setLibrary(undefined); setLibraryError(''); setPaging(false);
    void api('/api/assets/library/read', { projectRef, collections: ['character', 'studio'], ...(query.trim() ? { query: query.trim() } : {}), limit: 20 }, AssetLibraryReadOutputSchema, request.signal)
      .then(value => { if (!request.signal.aborted) setLibrary(value); })
      .catch(e => { if (!request.signal.aborted) setLibraryError(message(e)); });
    return () => { request.abort(); pagingRequest.current?.abort(); };
  }, [open, projectRef, query, refresh]);
  useEffect(() => {
    if (choice?.kind !== 'file') { setFilePreview(''); return; }
    const reader = new FileReader(); setFilePreview('');
    reader.onload = () => { if (typeof reader.result === 'string') setFilePreview(reader.result); };
    reader.readAsDataURL(choice.file);
    return () => { reader.onload = null; reader.abort(); };
  }, [choice]);
  async function more() {
    if (!library?.nextCursor || paging) return;
    const request = new AbortController(); pagingRequest.current = request;
    setPaging(true); setLibraryError('');
    try {
      const page = await api('/api/assets/library/read', { projectRef, collections: ['character', 'studio'], ...(query.trim() ? { query: query.trim() } : {}), catalogVersion: library.catalogVersion, after: library.nextCursor, limit: 20 }, AssetLibraryReadOutputSchema, request.signal);
      if (!request.signal.aborted) setLibrary(current => current?.catalogVersion === page.catalogVersion ? { ...page, assets: [...current.assets, ...page.assets] } : current);
    } catch (e) { if (!request.signal.aborted) setLibraryError(message(e)); } finally { if (!request.signal.aborted) setPaging(false); }
  }
  async function write(operation: Pending) {
    setError('');
    try {
      await recovery.run(operation, request => api(request.path, request.input, ProjectCoverWriteOutputSchema));
    } catch (e) {
      setError(isWriteRejection(e) ? message(e) : UNCONFIRMED_WRITE_MESSAGE); return;
    }
    // A replay can refer to a cover that was subsequently changed elsewhere.
    try {
      const current = await api('/api/projects/cover/read', { projectRef }, ProjectCoverStateSchema);
      setData(current); onChange(current); setChoice(undefined); setOpen(false);
    } catch { setError('封面操作已确认，请重新读取当前封面。'); }
  }
  async function save() {
    if (!data || !choice || locked) return;
    const base = { projectRef, expectedCoverRevision: data.revision, idempotencyKey: crypto.randomUUID() };
    if (choice.kind === 'asset') {
      const { asset } = choice;
      if (asset.collection !== 'character' && asset.collection !== 'studio') return;
      await write({ path: '/api/projects/cover/set', input: { ...base, cover: { scopeRef: asset.scopeRef, collection: asset.collection, assetRef: asset.assetRef, expectedSourceRevision: asset.sourceStateRevision } } });
    } else {
      setPreparing(true);
      try {
        await write({ path: '/api/projects/cover/import', input: { ...base, declaredMimeType: choice.file.type as ProjectCoverImportInput['declaredMimeType'], dataBase64: await fileBase64(choice.file), source: { kind: 'user_import', note: '网页上传作品封面' } } });
      } catch (e) { setError(message(e)); } finally { setPreparing(false); }
    }
  }
  function chooseFile(file?: File) {
    setError('');
    if (!file) { setChoice(undefined); return; }
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || !file.size || file.size > 16 * 1024 * 1024) { setError('请选择 16 MB 以内的 PNG、JPEG 或 WebP 图片。'); return; }
    setChoice({ kind: 'file', file });
  }
  const preview = choice?.kind === 'file' ? filePreview : choice?.kind === 'asset' ? libraryAssetUrl(choice.asset) : data?.cover ? projectCoverUrl(projectRef, data.cover.assetRef) : '';
  return <Dialog.Root open={open} onOpenChange={value => { if (!busy) setOpen(value); }}>
    <Dialog.Trigger asChild><Button variant="outline">{hasCover ? '更换封面' : '设置封面'}</Button></Dialog.Trigger>
    <Dialog.Portal><Dialog.Overlay className="project-cover-overlay" /><Dialog.Content className="project-cover-dialog">
      <header><div><Dialog.Title>作品封面</Dialog.Title><Dialog.Description>上传图片或选择本作品的已有素材，用于作品列表、概览和侧栏。</Dialog.Description></div><Dialog.Close asChild><Button variant="ghost" disabled={busy} aria-label="关闭封面设置"><Icon name="close" /></Button></Dialog.Close></header>
      {error && <div role="alert" className="status-error"><p>{error}</p><Button variant="ghost" disabled={busy} onClick={() => setRefresh(value => value + 1)}>重新读取</Button></div>}
      {recovery.pending && !busy && <div role="status" className="status-info"><p>上次操作的结果尚未确认。</p><Button onClick={() => void write(recovery.pending!)}>核对并重试</Button></div>}
      {!data && !error && <p role="status">正在读取封面…</p>}
      <div className="project-cover-preview">{preview ? <img src={preview} alt={choice ? '待保存封面预览' : '当前作品封面'} /> : <span><Icon name="reading" />尚未设置专用封面</span>}</div>
      <div className="project-cover-upload"><ImageFilePicker label="上传作品封面" fileName={choice?.kind === 'file' ? choice.file.name : undefined} disabled={locked || !data} onFile={chooseFile} /><span>PNG、JPEG、WebP · 最大 16 MB</span></div>
      <section className="project-cover-library" aria-label="选择已有素材"><div className="project-cover-library-heading"><h3>从已有素材选择</h3><Input aria-label="搜索封面素材" placeholder="搜索素材" value={query} disabled={locked || paging} maxLength={200} onChange={event => setQuery(event.target.value)} /></div>
        {libraryError && <p role="alert">{libraryError}<Button variant="ghost" disabled={locked} onClick={() => setRefresh(value => value + 1)}>重新读取素材</Button></p>}
        {!library && !libraryError && <p role="status">正在读取素材…</p>}
        {library && !library.assets.length && <p className="detail-muted">{query.trim() ? '没有匹配的素材。' : '这部作品还没有图片，可以直接上传封面。'}</p>}
        <div className="project-cover-options">{library?.assets.map(asset => <button type="button" key={`${asset.scopeRef}:${asset.collection}:${asset.assetRef}`} disabled={locked || !data} aria-pressed={choice?.kind === 'asset' && choice.asset.assetRef === asset.assetRef && choice.asset.scopeRef === asset.scopeRef} onClick={() => setChoice({ kind: 'asset', asset })}><img src={libraryAssetUrl(asset)} alt={asset.title} loading="lazy" /><strong>{asset.title}</strong><small>{asset.adopted ? '已采用素材' : '候选素材'}{asset.needsReview ? ' · 待复核' : ''}</small></button>)}</div>
        {library?.nextCursor && <Button variant="outline" disabled={paging || locked} onClick={() => void more()}>{paging ? '正在读取…' : '加载更多素材'}</Button>}
      </section>
      <footer><div>{data?.cover && <Button variant="ghost" disabled={locked} onClick={() => void write({ path: '/api/projects/cover/set', input: { projectRef, expectedCoverRevision: data.revision, idempotencyKey: crypto.randomUUID(), cover: null } })}>清除封面</Button>}<p>未设置时使用自动素材预览。</p></div><Button disabled={locked || !data || !choice} onClick={() => void save()}>{busy ? '正在保存…' : '保存封面'}</Button></footer>
    </Dialog.Content></Dialog.Portal>
  </Dialog.Root>;
}
