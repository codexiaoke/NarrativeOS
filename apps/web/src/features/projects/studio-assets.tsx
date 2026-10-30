import { DeleteContent } from '../recycle/delete-content';
import { useEffect, useState } from 'react';
import { Dialog } from 'radix-ui';
import { StudioReadOutputSchema, StudioWriteOutputSchema, type StudioReadOutput, type VisualImportInput, type VisualAdoptInput, type VisualReviewInput } from '@narrativeos/contracts/studio';
import { api } from '../../lib/api-client';
import { Button } from '@/components/ui/button';
import { ImageFilePicker } from '@/components/ui/image-file-picker';
import { AssetAdoptionBadge } from '@/components/media/asset-adoption-badge';
import { Icon } from '@/components/ui/icon';
import { useWriteRecovery } from '@/lib/use-write-recovery';
import { isWriteRejection, UNCONFIRMED_WRITE_MESSAGE } from '@/lib/write-recovery';
import { AssetReferenceGuide } from './asset-reference-guide';
type Pending = { path: '/api/studio/import'; input: VisualImportInput } | { path: '/api/studio/adopt'; input: VisualAdoptInput } | { path: '/api/studio/review'; input: VisualReviewInput };

const kindName = { prop: '道具', scene: '场景', storyboard: '分镜图' };
const reasonName = { source_changed: '剧本或地点已变化', design_changed: '视觉设计已变化', prompt_changed: '提示词已变化' };
const latest = <T extends { version: number }>(rows: readonly T[]) => rows.reduce<T | undefined>((a, b) => !a || b.version > a.version ? b : a, undefined);
const imageUrl = (scopeRef: string, assetRef: string) => `/api/studio/files/${encodeURIComponent(assetRef)}?scopeRef=${encodeURIComponent(scopeRef)}`;
const message = (error: unknown) => error instanceof Error ? error.message : '操作暂时无法完成。';
function fileBase64(file: File) { return new Promise<string>((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => typeof reader.result === 'string' ? resolve(reader.result.slice(reader.result.indexOf(',') + 1)) : reject(new Error('无法读取图片。'));
  reader.onerror = () => reject(new Error('无法读取图片。'));
  reader.readAsDataURL(file);
}); }

export function StudioAssets({ scopeRef, kindFilter, selectedRef, onSelect }: {
  scopeRef: string; kindFilter: string; selectedRef: string; onSelect(ref: string): void;
}) {
  const [data, setData] = useState<StudioReadOutput>();
  const [readState, setReadState] = useState<'loading' | 'ready' | 'failed'>('loading');
  const [refresh, setRefresh] = useState(0);
  const [error, setError] = useState('');
  const [preparing, setPreparing] = useState(false);
  const recovery = useWriteRecovery<Pending>(`studio-assets:${scopeRef}`);
  const busy = preparing || recovery.busy, locked = busy || !!recovery.pending || readState !== 'ready';
  const [fileChoice, setFileChoice] = useState<{ subjectRef: string; file: File }>();
  const [compare, setCompare] = useState<string[]>([]);
  const [viewer, setViewer] = useState<string[]>([]);
  const [query, setQuery] = useState('');
  const [original, setOriginal] = useState(false);
  const [reviewChoice, setReviewChoice] = useState<{ candidateRef: string; note: string }>();
  useEffect(() => {
    const controller = new AbortController();
    setData(current => current?.scopeRef === scopeRef ? current : undefined); setReadState('loading'); setError(''); setReviewChoice(undefined);
    void api('/api/studio/read', { scopeRef, detail: 'full' }, StudioReadOutputSchema, controller.signal)
      .then(value => { if (!controller.signal.aborted) { setData(value); setReadState('ready'); } })
      .catch(e => { if (!controller.signal.aborted) { setError(message(e)); setReadState('failed'); } });
    return () => controller.abort();
  }, [scopeRef, refresh]);
  useEffect(() => { setQuery(''); setFileChoice(undefined); setReviewChoice(undefined); }, [kindFilter]);
  async function write(operation: Pending) {
    setError('');
    try { await recovery.run(operation, request => api(request.path, request.input, StudioWriteOutputSchema)); setRefresh(value => value + 1); }
    catch (e) { setError(isWriteRejection(e) ? message(e) : UNCONFIRMED_WRITE_MESSAGE); }
  }
  const subjects = data ? [...new Set(data.subjects.map(item => item.subjectRef))].map(ref => latest(data.subjects.filter(item => item.subjectRef === ref))!) : [];
  const visibleSubjects = kindFilter === 'all' ? subjects : subjects.filter(subject => subject.kind === kindFilter);
  const selectedSubject = visibleSubjects.find(row => row.subjectRef === selectedRef) ?? visibleSubjects[0];
  const matchingSubjects = visibleSubjects.filter(row => row.name.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()));
  const heading = kindFilter === 'all' ? '道具、场景与分镜图' : kindName[kindFilter as keyof typeof kindName] ?? '视觉资产';
  const assetByRef = new Map(data?.assets.map(item => [item.assetRef, item]));
  const candidateByRef = new Map(data?.candidates.map(item => [item.candidateRef, item]));
  const candidateReview = (ref: string) => data?.candidateReviews.find(item => item.ref === ref)?.reasons ?? [];
  const currentAdoption = (ref: string) => data?.adoptions.filter(item => item.subjectRef === ref).at(-1)?.candidateRef;
  const label = (ref: string) => { const candidate = candidateByRef.get(ref); if (!candidate || !data) return '候选图';
    const subject = subjects.find(item => item.subjectRef === candidate.subjectRef);
    return `${subject?.name ?? '视觉资产'} · 候选 ${data.candidates.filter(item => item.subjectRef === candidate.subjectRef).findIndex(item => item.candidateRef === ref) + 1}`;
  };
  async function upload(subjectRef: string) {
    if (!data || fileChoice?.subjectRef !== subjectRef || locked) return;
    setPreparing(true); setError('');
    try {
    const file = fileChoice.file;
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || file.size > 16 * 1024 * 1024) throw new Error('请选择 16 MB 以内的 PNG、JPEG 或 WebP 图片。');
    await write({ path: '/api/studio/import', input: { scopeRef, expectedStudioRevision: data.revision, idempotencyKey: crypto.randomUUID(), subjectRef,
      declaredMimeType: file.type as VisualImportInput['declaredMimeType'], dataBase64: await fileBase64(file), source: { kind: 'user_import', note: '网页上传' } } });
    } catch (e) { setError(message(e)); } finally { setPreparing(false); }
  }
  return <section aria-label={heading} className="asset-section asset-detail-section space-y-4">
    {kindFilter === 'scene' && <AssetReferenceGuide kind="scene" />}
    {recovery.pending && !busy && <div role="status" className="space-y-2"><p className="text-sm">上次保存的结果尚未确认，重试会核对同一次操作。</p><Button size="sm" onClick={() => void write(recovery.pending!)}>核对并重试视觉资产操作</Button></div>}
    {compare.length > 0 && <div className="asset-compare-bar"><span>已选 {compare.length} 张用于对比</span><Button size="sm" variant="outline" disabled={compare.length !== 2} onClick={() => { setViewer(compare); setOriginal(false); }}>比较两张</Button><Button size="sm" variant="ghost" onClick={() => setCompare([])}>清空选择</Button></div>}
    {error && <div role="alert" className="rounded-lg border border-rose-400/30 p-3 text-sm text-rose-300"><p>{error}</p>{readState === 'failed' && data && <p>上次读取的素材保留在下方，重新读取后可继续操作。</p>}<Button size="sm" variant="ghost" disabled={busy || readState === 'loading'} onClick={() => setRefresh(value => value + 1)}>重新读取素材</Button></div>}
    <div className="asset-browser studio-material-workspace">
    <aside className="asset-directory" aria-label={`${heading}素材目录`}>
      <div className="asset-directory-heading"><h2>{heading}</h2><span>{data ? visibleSubjects.length : '…'}</span></div>
      <label className="detail-search"><Icon name="search" /><input aria-label={`搜索${heading}`} placeholder={`搜索${heading}`} value={query} onChange={event => setQuery(event.target.value)} /></label>
      <nav className="asset-directory-list" aria-label={`切换${heading}素材`}>{matchingSubjects.map(subject => {
        const candidates = data?.candidates.filter(row => row.subjectRef === subject.subjectRef) ?? [];
        const adopted = candidates.find(row => row.candidateRef === currentAdoption(subject.subjectRef));
        const preview = adopted ?? [...candidates].sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
        const asset = preview && assetByRef.get(preview.assetRef);
        return <button type="button" key={subject.subjectRef} title={subject.name} aria-label={`查看${subject.name}的素材`} aria-current={selectedSubject?.subjectRef === subject.subjectRef ? 'page' : undefined} disabled={busy || !!recovery.pending} onClick={() => { onSelect(subject.subjectRef); setFileChoice(undefined); setReviewChoice(undefined); }}>
          <StudioThumbnail key={asset?.assetRef ?? 'empty'} scopeRef={scopeRef} asset={asset} name={subject.name} />
          <span><strong>{subject.name}</strong><small data-adopted={!!adopted || undefined}>{adopted && <Icon name="check" />}{candidates.length ? `${candidates.length} 张 · ${adopted ? '已采用' : '候选'}` : '暂无图片'}</small></span>
        </button>;
      })}</nav>
      {data && !matchingSubjects.length && <p className="detail-muted">{query.trim() ? `没有匹配的${heading}。` : `尚无${heading}设计。`}</p>}
    </aside>
    <div className="asset-browser-content">
    {readState === 'loading' && <p role="status" className="detail-muted">正在读取{heading}素材…</p>}
    {data && !visibleSubjects.length && <div className="asset-empty-state"><Icon name="assets" /><h3>还没有{heading}设计</h3><p>在 AI 客户端讨论并保存设计后，图片候选会显示在这里。也可以查看其他素材分类。</p></div>}
    {(selectedSubject ? [selectedSubject] : []).map(subject => {
      const candidates = (data?.candidates.filter(item => item.subjectRef === subject.subjectRef) ?? [])
        .sort((a, b) => Number(currentAdoption(subject.subjectRef) === b.candidateRef) - Number(currentAdoption(subject.subjectRef) === a.candidateRef));
      const prompt = latest(data?.prompts.filter(item => item.subjectRef === subject.subjectRef) ?? []);
      const stale = data?.subjectReviews.some(item => item.ref === subject.subjectRef) ?? false;
      return <div key={subject.subjectRef}><header className="asset-detail-heading"><h2>{subject.name}</h2><p>{kindName[subject.kind]} · 设计第 {subject.version} 版</p></header>
        <div className="asset-adoption-summary">{candidates.some(candidate => currentAdoption(subject.subjectRef) === candidate.candidateRef) ? <AssetAdoptionBadge count={1} /> : <span className="asset-not-adopted">{candidates.length ? '尚未采用图片' : '暂无图片'}</span>}<span>共 {candidates.length} 张图片</span><span className="asset-viewing-hint">蓝色背景 · 正在查看</span></div>
        <article className="asset-look asset-review-layout">
        <aside className="asset-context"><details className="workspace-disclosure"><summary>设计说明与来源</summary><div><p className="text-xs text-muted-foreground">{kindName[subject.kind]} · 设计第 {subject.version} 版</p><h4 className="font-medium">{subject.name}</h4><p className="mt-1 whitespace-pre-wrap text-sm">{subject.description}</p><p className="mt-1 text-xs text-muted-foreground">来源：{subject.source.kind === 'user' ? '用户' : 'AI 提案'} · {subject.source.note}</p>{stale && <p role="status" className="mt-2 text-sm text-amber-300">原始剧本或地点已变化，请先复核设计。</p>}</div></details>
        {stale && <p role="status" className="text-xs text-amber-300">设计的关联来源已变化，需要复核。</p>}
        {prompt && <details className="rounded-md bg-muted/60 p-3 text-sm"><summary className="cursor-pointer font-medium">{prompt.purpose}提示词 · 第 {prompt.version} 版</summary><p className="mt-2 whitespace-pre-wrap leading-6">{prompt.text}</p></details>}
        <details className="workspace-disclosure"><summary>导入图片候选</summary><div className="flex flex-wrap items-center gap-2"><ImageFilePicker label={`选择${subject.name}图片`} fileName={fileChoice?.subjectRef === subject.subjectRef ? fileChoice.file.name : undefined} disabled={locked} onFile={file => setFileChoice(file ? { subjectRef: subject.subjectRef, file } : undefined)} /><Button variant="outline" disabled={locked || fileChoice?.subjectRef !== subject.subjectRef || stale} onClick={() => void upload(subject.subjectRef)}>导入为候选</Button></div></details></aside>
        <div className="asset-gallery-stage"><div className="section-title"><h4>{subject.name}</h4><span>{candidates.some(candidate => currentAdoption(subject.subjectRef) === candidate.candidateRef) ? '已采用 1 张 · ' : ''}共 {candidates.length} 张图片</span></div>
        {!candidates.length && <div className="asset-empty-state"><Icon name="assets" /><h3>还没有图片候选</h3><p>这项设计已保存，可以导入图片候选，或直接切换其他{heading}。</p></div>}
        {!!candidates.length && <div className="asset-gallery-grid">{candidates.map(candidate => { const asset = assetByRef.get(candidate.assetRef); if (!asset) return null;
          const reasons = candidateReview(candidate.candidateRef), adopted = currentAdoption(subject.subjectRef) === candidate.candidateRef;
          return <div key={candidate.candidateRef} className="asset-candidate" data-adopted={adopted || undefined}><button type="button" aria-label={`查看${label(candidate.candidateRef)}原图`} className="asset-candidate-preview" onClick={() => { setViewer([candidate.candidateRef]); setOriginal(false); }}><img src={imageUrl(scopeRef, asset.assetRef)} alt={label(candidate.candidateRef)} className="max-h-full max-w-full object-contain" />{adopted && <AssetAdoptionBadge overlay />}</button><div className="asset-candidate-meta space-y-2 text-sm"><div className="asset-caption"><p>{label(candidate.candidateRef)}</p>{adopted && <AssetAdoptionBadge />}{!!reasons.length && <span className="state-badge" data-state="review">待复核</span>}</div><p className="asset-dimensions">{asset.width} × {asset.height}</p><details className="asset-provenance"><summary>来源与版本</summary><p className="text-xs text-muted-foreground">{asset.width} × {asset.height} · {asset.source.kind === 'client_generated' ? `客户端生成 · ${asset.source.client ?? '未知客户端'}` : '用户导入'} · 设计第 {candidate.subjectVersion} 版</p>{asset.reusedFrom && <p className="text-xs text-muted-foreground">从作品素材复用：{asset.reusedFrom.note} · <a href={`/?project=${encodeURIComponent(asset.reusedFrom.projectRef)}`} target="_blank" rel="noopener noreferrer" className="underline">查看来源作品</a></p>}{reasons.length > 0 && <p className="text-amber-300">待复核：{reasons.map(reason => reasonName[reason]).join('、')}</p>}</details><div className="flex flex-wrap gap-2"><Button size="sm" variant="outline" aria-pressed={compare.includes(candidate.candidateRef)} onClick={() => setCompare(current => current.includes(candidate.candidateRef) ? current.filter(ref => ref !== candidate.candidateRef) : [...current.slice(-1), candidate.candidateRef])}>{compare.includes(candidate.candidateRef) ? '取消对比' : '加入对比'}</Button>{reasons.length > 0 && <Button size="sm" variant="outline" disabled={locked} onClick={() => setReviewChoice({ candidateRef: candidate.candidateRef, note: '' })}>复核这张</Button>}<Button size="sm" disabled={locked || adopted || !!reasons.length || !data} onClick={() => void write({ path: '/api/studio/adopt', input: { scopeRef, expectedStudioRevision: data!.revision, idempotencyKey: crypto.randomUUID(), subjectRef: subject.subjectRef, candidateRef: candidate.candidateRef } })}>{adopted ? '已采用' : '采用这张'}</Button><DeleteContent scopeRef={scopeRef} targets={[{ kind: 'visual_image', ref: candidate.candidateRef }]} onChanged={() => setRefresh(value => value + 1)} /></div>{reviewChoice?.candidateRef === candidate.candidateRef && <div className="space-y-2 rounded-md border p-2"><label className="block text-xs font-medium" htmlFor={`visual-review-${candidate.candidateRef}`}>对照当前剧本和设计，说明这张图仍可使用的理由</label><textarea id={`visual-review-${candidate.candidateRef}`} rows={3} maxLength={2000} disabled={locked} value={reviewChoice.note} onChange={event => setReviewChoice({ candidateRef: candidate.candidateRef, note: event.target.value })} className="w-full rounded-md border bg-background p-2 text-sm" /><div className="flex gap-2"><Button size="sm" disabled={locked || !reviewChoice.note.trim()} onClick={() => void write({ path: '/api/studio/review', input: { scopeRef, expectedStudioRevision: data!.revision, idempotencyKey: crypto.randomUUID(), candidateRef: candidate.candidateRef, note: reviewChoice.note.trim() } })}>确认复核</Button><Button size="sm" variant="outline" onClick={() => setReviewChoice(undefined)}>取消</Button></div></div>}</div></div>;
        })}</div>}</div>
      </article></div>;
    })}
    </div></div>
    <Dialog.Root open={viewer.length > 0} onOpenChange={open => { if (!open) setViewer([]); }}><Dialog.Portal><Dialog.Overlay className="fixed inset-0 z-40 bg-black/80" /><Dialog.Content className="fixed left-1/2 top-1/2 z-50 flex h-[94dvh] w-[96vw] max-w-[1800px] -translate-x-1/2 -translate-y-1/2 flex-col rounded-xl bg-background p-3 shadow-2xl sm:p-5"><div className="mb-3 flex flex-wrap items-center justify-between gap-3"><div><Dialog.Title className="font-semibold">{viewer.length === 2 ? '图片对比' : '查看原图'}</Dialog.Title><Dialog.Description className="text-sm text-muted-foreground">可切换到实际像素大小查看细节。</Dialog.Description></div><div className="flex gap-2"><Button variant="outline" onClick={() => setOriginal(value => !value)}>{original ? '适合窗口' : '100% 原图'}</Button><Dialog.Close asChild><Button variant="outline">关闭</Button></Dialog.Close></div></div><div className={`grid min-h-0 flex-1 gap-3 overflow-y-auto ${viewer.length === 2 ? 'grid-cols-1 sm:grid-cols-2' : 'grid-cols-1'}`}>{viewer.map(ref => { const candidate = candidateByRef.get(ref), asset = candidate && assetByRef.get(candidate.assetRef); if (!candidate || !asset) return null;
      return <div key={ref} className="flex min-h-48 flex-col overflow-hidden rounded-lg border"><div className="min-h-0 flex-1 overflow-auto bg-neutral-950 text-center"><img src={imageUrl(scopeRef, asset.assetRef)} alt={`${label(ref)}原图`} className={original ? 'mx-auto max-w-none' : 'mx-auto h-full max-h-full max-w-full object-contain'} style={original ? { width: asset.width, height: asset.height } : undefined} /></div><div className="flex flex-wrap items-center justify-between gap-2 p-2 text-xs"><span>{label(ref)} · {asset.width} × {asset.height}</span><a className="underline" href={imageUrl(scopeRef, asset.assetRef)} target="_blank" rel="noopener noreferrer">新标签打开原图</a></div></div>;
    })}</div></Dialog.Content></Dialog.Portal></Dialog.Root>
  </section>;
}

function StudioThumbnail({ scopeRef, asset, name }: { scopeRef: string; asset: StudioReadOutput['assets'][number] | undefined; name: string }) {
  const [failed, setFailed] = useState(false);
  return <span className="asset-directory-thumbnail">{asset && !failed ? <img src={imageUrl(scopeRef, asset.assetRef)} alt={`${name}的素材缩略图`} loading="lazy" decoding="async" onError={() => setFailed(true)} /> : <Icon name="assets" />}</span>;
}
