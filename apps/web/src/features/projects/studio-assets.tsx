import { useEffect, useState } from 'react';
import { Dialog } from 'radix-ui';
import { StudioReadOutputSchema, StudioWriteOutputSchema, type StudioReadOutput } from '@narrativeos/contracts/studio';
import { api } from '../../lib/api-client';
import { Button } from '@/components/ui/button';
import { ImageFilePicker } from '@/components/ui/image-file-picker';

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

export function StudioAssets({ scopeRef, kindFilter }: { scopeRef: string; kindFilter: string }) {
  const [data, setData] = useState<StudioReadOutput>();
  const [refresh, setRefresh] = useState(0);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [fileChoice, setFileChoice] = useState<{ subjectRef: string; file: File }>();
  const [compare, setCompare] = useState<string[]>([]);
  const [viewer, setViewer] = useState<string[]>([]);
  const [original, setOriginal] = useState(false);
  const [reviewChoice, setReviewChoice] = useState<{ candidateRef: string; note: string }>();
  useEffect(() => {
    const controller = new AbortController(); setData(undefined); setError(''); setReviewChoice(undefined);
    void api('/api/studio/read', { scopeRef }, StudioReadOutputSchema, controller.signal)
      .then(value => { if (!controller.signal.aborted) setData(value); })
      .catch(e => { if (!controller.signal.aborted) setError(message(e)); });
    return () => controller.abort();
  }, [scopeRef, refresh]);
  async function act(work: () => Promise<unknown>) {
    setBusy(true); setError('');
    try { await work(); setRefresh(value => value + 1); }
    catch (e) { setError(message(e)); }
    finally { setBusy(false); }
  }
  const subjects = data ? [...new Set(data.subjects.map(item => item.subjectRef))].map(ref => latest(data.subjects.filter(item => item.subjectRef === ref))!) : [];
  const visibleSubjects = kindFilter === 'all' ? subjects : subjects.filter(subject => subject.kind === kindFilter);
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
    if (!data || fileChoice?.subjectRef !== subjectRef) return;
    const file = fileChoice.file;
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || file.size > 16 * 1024 * 1024) throw new Error('请选择 16 MB 以内的 PNG、JPEG 或 WebP 图片。');
    await api('/api/studio/import', { scopeRef, expectedStudioRevision: data.revision, idempotencyKey: crypto.randomUUID(), subjectRef,
      declaredMimeType: file.type, dataBase64: await fileBase64(file), source: { kind: 'user_import', note: '网页上传' } }, StudioWriteOutputSchema);
  }
  return <section aria-label={heading} className="asset-section space-y-4">
    <div className="asset-section-heading"><div><h3>{heading}</h3><p className="text-sm text-muted-foreground">候选图可以放大比较；确认后按具体用途采用。</p></div><div className="flex gap-2"><Button variant="outline" disabled={compare.length !== 2} onClick={() => { setViewer(compare); setOriginal(false); }}>比较两张</Button><Button variant="outline" disabled={busy} onClick={() => setRefresh(value => value + 1)}>刷新</Button></div></div>
    {data && <p className="text-sm text-muted-foreground">{kindFilter === 'prop' ? data.referenceStandard.prop : kindFilter === 'storyboard' ? data.referenceStandard.storyboard : data.referenceStandard.scene}</p>}
    {error && <p role="alert" className="rounded-lg border border-rose-400/30 p-3 text-sm text-rose-300">{error}</p>}
    {!data && !error && <p role="status">正在读取视觉资产…</p>}
    {data && !visibleSubjects.length && <p className="text-sm text-muted-foreground">还没有{heading}内容。可以先与 AI 讨论，再保存到作品。</p>}
    {visibleSubjects.map(subject => {
      const candidates = data?.candidates.filter(item => item.subjectRef === subject.subjectRef) ?? [];
      const prompt = latest(data?.prompts.filter(item => item.subjectRef === subject.subjectRef) ?? []);
      const preparation = prompt && data?.promptPreparations.find(item => item.promptRef === prompt.promptRef && item.version === prompt.version)?.preparation;
      const stale = data?.subjectReviews.some(item => item.ref === subject.subjectRef) ?? false;
      return <article key={subject.subjectRef} className="asset-look space-y-3">
        <div><p className="text-xs text-muted-foreground">{kindName[subject.kind]} · 设计第 {subject.version} 版</p><h4 className="font-medium">{subject.name}</h4><p className="mt-1 whitespace-pre-wrap text-sm">{subject.description}</p><p className="mt-1 text-xs text-muted-foreground">来源：{subject.source.kind === 'user' ? '用户' : 'AI 提案'} · {subject.source.note}</p>{stale && <p role="status" className="mt-2 text-sm text-amber-300">原始剧本或地点已变化，请先复核设计。</p>}</div>
        {prompt && <details className="rounded-md bg-muted/60 p-3 text-sm"><summary className="cursor-pointer font-medium">{prompt.purpose}提示词 · 第 {prompt.version} 版</summary><p className="mt-2 whitespace-pre-wrap leading-6">{prompt.text}</p>{preparation?.status === 'draft' && <p role="status" className="mt-2 text-amber-300">{preparation.issues.join('；')}</p>}{subject.kind === 'scene' && preparation?.executionText && <><p className="mt-2 font-medium">生成用完整提示词（已包含无人物四宫格规范）</p><p className="whitespace-pre-wrap leading-6">{preparation.executionText}</p><p className="mt-2 text-muted-foreground">准备完整；实际画面仍须查看原图验收。</p></>}</details>}
        <div className="flex flex-wrap items-center gap-2"><ImageFilePicker label={`选择${subject.name}图片`} fileName={fileChoice?.subjectRef === subject.subjectRef ? fileChoice.file.name : undefined} disabled={busy} onFile={file => setFileChoice(file ? { subjectRef: subject.subjectRef, file } : undefined)} /><Button variant="outline" disabled={busy || fileChoice?.subjectRef !== subject.subjectRef || stale} onClick={() => void act(() => upload(subject.subjectRef))}>导入为候选</Button></div>
        {!candidates.length && <p className="text-sm text-muted-foreground">还没有图片候选。</p>}
        {!!candidates.length && <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{candidates.map(candidate => { const asset = assetByRef.get(candidate.assetRef); if (!asset) return null;
          const reasons = candidateReview(candidate.candidateRef), adopted = currentAdoption(subject.subjectRef) === candidate.candidateRef;
          return <div key={candidate.candidateRef} className="asset-candidate"><button type="button" aria-label={`查看${label(candidate.candidateRef)}原图`} className="asset-candidate-preview" onClick={() => { setViewer([candidate.candidateRef]); setOriginal(false); }}><img src={imageUrl(scopeRef, asset.assetRef)} alt={label(candidate.candidateRef)} className="max-h-full max-w-full object-contain" /></button><div className="asset-candidate-meta space-y-2 text-sm"><p className="font-medium">{label(candidate.candidateRef)}{adopted ? ' · 已采用' : ''}</p><p className="text-xs text-muted-foreground">{asset.width} × {asset.height} · {asset.source.kind === 'client_generated' ? `客户端生成 · ${asset.source.client ?? '未知客户端'}` : '用户导入'} · 设计第 {candidate.subjectVersion} 版</p>{reasons.length > 0 && <p className="text-amber-300">待复核：{reasons.map(reason => reasonName[reason]).join('、')}</p>}<div className="flex flex-wrap gap-2"><Button size="sm" variant="outline" onClick={() => { setViewer([candidate.candidateRef]); setOriginal(false); }}>查看原图</Button><Button size="sm" variant="outline" aria-pressed={compare.includes(candidate.candidateRef)} onClick={() => setCompare(current => current.includes(candidate.candidateRef) ? current.filter(ref => ref !== candidate.candidateRef) : [...current.slice(-1), candidate.candidateRef])}>{compare.includes(candidate.candidateRef) ? '取消对比' : '加入对比'}</Button>{reasons.length > 0 && <Button size="sm" variant="outline" disabled={busy} onClick={() => setReviewChoice({ candidateRef: candidate.candidateRef, note: '' })}>复核这张</Button>}<Button size="sm" disabled={busy || adopted || !!reasons.length || !data} onClick={() => void act(() => api('/api/studio/adopt', { scopeRef, expectedStudioRevision: data!.revision, idempotencyKey: crypto.randomUUID(), subjectRef: subject.subjectRef, candidateRef: candidate.candidateRef }, StudioWriteOutputSchema))}>{adopted ? '已采用' : '采用这张'}</Button></div>{reviewChoice?.candidateRef === candidate.candidateRef && <div className="space-y-2 rounded-md border p-2"><label className="block text-xs font-medium" htmlFor={`visual-review-${candidate.candidateRef}`}>对照当前剧本和设计，说明这张图仍可使用的理由</label><textarea id={`visual-review-${candidate.candidateRef}`} rows={3} maxLength={2000} value={reviewChoice.note} onChange={event => setReviewChoice({ candidateRef: candidate.candidateRef, note: event.target.value })} className="w-full rounded-md border bg-background p-2 text-sm" /><div className="flex gap-2"><Button size="sm" disabled={busy || !reviewChoice.note.trim()} onClick={() => void act(() => api('/api/studio/review', { scopeRef, expectedStudioRevision: data!.revision, idempotencyKey: crypto.randomUUID(), candidateRef: candidate.candidateRef, note: reviewChoice.note.trim() }, StudioWriteOutputSchema))}>确认复核</Button><Button size="sm" variant="outline" onClick={() => setReviewChoice(undefined)}>取消</Button></div></div>}</div></div>;
        })}</div>}
      </article>;
    })}
    <Dialog.Root open={viewer.length > 0} onOpenChange={open => { if (!open) setViewer([]); }}><Dialog.Portal><Dialog.Overlay className="fixed inset-0 z-40 bg-black/80" /><Dialog.Content className="fixed left-1/2 top-1/2 z-50 flex h-[94dvh] w-[96vw] max-w-[1800px] -translate-x-1/2 -translate-y-1/2 flex-col rounded-xl bg-background p-3 shadow-2xl sm:p-5"><div className="mb-3 flex flex-wrap items-center justify-between gap-3"><div><Dialog.Title className="font-semibold">{viewer.length === 2 ? '图片对比' : '查看原图'}</Dialog.Title><Dialog.Description className="text-sm text-muted-foreground">可切换到实际像素大小查看细节。</Dialog.Description></div><div className="flex gap-2"><Button variant="outline" onClick={() => setOriginal(value => !value)}>{original ? '适合窗口' : '100% 原图'}</Button><Dialog.Close asChild><Button variant="outline">关闭</Button></Dialog.Close></div></div><div className={`grid min-h-0 flex-1 gap-3 overflow-y-auto ${viewer.length === 2 ? 'grid-cols-1 sm:grid-cols-2' : 'grid-cols-1'}`}>{viewer.map(ref => { const candidate = candidateByRef.get(ref), asset = candidate && assetByRef.get(candidate.assetRef); if (!candidate || !asset) return null;
      return <div key={ref} className="flex min-h-48 flex-col overflow-hidden rounded-lg border"><div className="min-h-0 flex-1 overflow-auto bg-neutral-950 text-center"><img src={imageUrl(scopeRef, asset.assetRef)} alt={`${label(ref)}原图`} className={original ? 'mx-auto max-w-none' : 'mx-auto h-full max-h-full max-w-full object-contain'} style={original ? { width: asset.width, height: asset.height } : undefined} /></div><div className="flex flex-wrap items-center justify-between gap-2 p-2 text-xs"><span>{label(ref)} · {asset.width} × {asset.height}</span><a className="underline" href={imageUrl(scopeRef, asset.assetRef)} target="_blank" rel="noopener noreferrer">新标签打开原图</a></div></div>;
    })}</div></Dialog.Content></Dialog.Portal></Dialog.Root>
  </section>;
}
