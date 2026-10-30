import { DeleteContent } from '../recycle/delete-content';
import { useEffect, useState } from 'react';
import { Dialog } from 'radix-ui';
import { MediaReadOutputSchema, MediaWriteOutputSchema, type MediaReadOutput, type AssetImportInput, type AssetAdoptInput, type AssetReviewInput } from '@narrativeos/contracts/media';
import { api } from '../../lib/api-client';
import { Button } from '@/components/ui/button';
import { ImageFilePicker } from '@/components/ui/image-file-picker';
import { Icon } from '@/components/ui/icon';
import { AssetAdoptionBadge } from '@/components/media/asset-adoption-badge';
import { useWriteRecovery } from '@/lib/use-write-recovery';
import { isWriteRejection, UNCONFIRMED_WRITE_MESSAGE } from '@/lib/write-recovery';
type Pending = { path: '/api/assets/import'; input: AssetImportInput } | { path: '/api/assets/adopt'; input: AssetAdoptInput } | { path: '/api/assets/review'; input: AssetReviewInput };

const purposeName = { face_closeup: '脸部近景', full_body: '全身参考', side_profile: '侧脸参考', expression: '表情参考',
  outfit: '服装细节', action_pose: '动作姿态' };
const framingName = { head_and_shoulders: '头肩近景', head_to_toe: '头脚完整', detail_crop: '局部细节' };
const reasonName = { character_changed: '人物设定已变化', look_changed: '造型已变化', requirement_changed: '图片需求已变化', prompt_changed: '提示词已变化' };
const latest = <T extends { version: number }>(rows: readonly T[]) => rows.reduce<T | undefined>((a, b) => !a || b.version > a.version ? b : a, undefined);
const imageUrl = (scopeRef: string, assetRef: string) => `/api/media/files/${encodeURIComponent(assetRef)}?scopeRef=${encodeURIComponent(scopeRef)}`;
const message = (error: unknown) => error instanceof Error ? error.message : '操作暂时无法完成。';
function fileBase64(file: File) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => typeof reader.result === 'string' ? resolve(reader.result.slice(reader.result.indexOf(',') + 1)) : reject(new Error('无法读取图片。'));
    reader.onerror = () => reject(new Error('无法读取图片。'));
    reader.readAsDataURL(file);
  });
}

export function CharacterAssets({ scopeRef, characterRef, characterName }: { scopeRef: string; characterRef: string; characterName: string }) {
  const [data, setData] = useState<MediaReadOutput>();
  const [refresh, setRefresh] = useState(0);
  const [error, setError] = useState('');
  const [preparing, setPreparing] = useState(false);
  const recovery = useWriteRecovery<Pending>(`character-assets:${scopeRef}:${characterRef}`);
  const busy = preparing || recovery.busy, locked = busy || !!recovery.pending;
  const [fileChoice, setFileChoice] = useState<{ requirementRef: string; file: File }>();
  const [compare, setCompare] = useState<string[]>([]);
  const [viewer, setViewer] = useState<string[]>([]);
  const [lookRef, setLookRef] = useState('');
  const [requirementRef, setRequirementRef] = useState('');
  const [original, setOriginal] = useState(false);
  const [reviewChoice, setReviewChoice] = useState<{ candidateRef: string; note: string }>();
  useEffect(() => {
    const controller = new AbortController();
    setData(undefined); setError(''); setFileChoice(undefined); setCompare([]); setReviewChoice(undefined);
    void api('/api/assets/context', { scopeRef, characterRef, detail: 'full' }, MediaReadOutputSchema, controller.signal)
      .then(value => { if (!controller.signal.aborted) setData(value); })
      .catch(e => { if (!controller.signal.aborted) setError(message(e)); });
    return () => controller.abort();
  }, [scopeRef, characterRef, refresh]);
  async function write(operation: Pending) {
    setError('');
    try { await recovery.run(operation, request => api(request.path, request.input, MediaWriteOutputSchema)); setRefresh(value => value + 1); }
    catch (e) { setError(isWriteRejection(e) ? message(e) : UNCONFIRMED_WRITE_MESSAGE); }
  }
  const looks = data ? [...new Set(data.looks.map(item => item.lookRef))].map(ref => latest(data.looks.filter(item => item.lookRef === ref))!).sort((a, b) => b.createdAt.localeCompare(a.createdAt)) : [];
  const requirements = data ? [...new Set(data.requirements.map(item => item.requirementRef))].map(ref => latest(data.requirements.filter(item => item.requirementRef === ref))!) : [];
  const selectedLook = looks.find(row => row.lookRef === lookRef) ?? looks[0];
  const lookRequirements = requirements.filter(row => row.lookRef === selectedLook?.lookRef);
  const selectedRequirement = lookRequirements.find(row => row.requirementRef === requirementRef) ?? lookRequirements[0];
  const assetByRef = new Map(data?.assets.map(item => [item.assetRef, item]));
  const candidateByRef = new Map(data?.candidates.map(item => [item.candidateRef, item]));
  const candidateReview = (ref: string) => data?.candidateReviews.find(item => item.ref === ref)?.reasons ?? [];
  const adoptedByRequirement = new Map(data?.adoptions.map(item => [item.requirementRef, item.candidateRef]));
  const currentAdoption = (ref: string) => adoptedByRequirement.get(ref);
  const adoptedCandidates = data?.candidates.filter(candidate => currentAdoption(candidate.requirementRef) === candidate.candidateRef) ?? [];
  const candidateLabel = (ref: string) => {
    const candidate = candidateByRef.get(ref);
    if (!candidate || !data) return '候选图片';
    const requirement = requirements.find(item => item.requirementRef === candidate.requirementRef);
    const index = data.candidates.filter(item => item.requirementRef === candidate.requirementRef).findIndex(item => item.candidateRef === ref);
    return `${requirement ? purposeName[requirement.purpose] : '图片'} · 候选 ${index + 1}`;
  };
  const selectCompare = (ref: string) => setCompare(current => current.includes(ref) ? current.filter(item => item !== ref) : [...current.slice(-1), ref]);
  async function upload(requirementRef: string) {
    if (!data || fileChoice?.requirementRef !== requirementRef || locked) return;
    setPreparing(true); setError('');
    try {
    const file = fileChoice.file;
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || file.size > 16 * 1024 * 1024) throw new Error('请选择 16 MB 以内的 PNG、JPEG 或 WebP 图片。');
    await write({ path: '/api/assets/import', input: { scopeRef, expectedMediaRevision: data.revision, idempotencyKey: crypto.randomUUID(), requirementRef,
      declaredMimeType: file.type as AssetImportInput['declaredMimeType'], dataBase64: await fileBase64(file), source: { kind: 'user_import', note: '网页上传' } } });
    } catch (e) { setError(message(e)); } finally { setPreparing(false); }
  }
  return <section aria-label={`${characterName}的人物资产`} className="asset-section asset-detail-section space-y-4">
    <header className="asset-detail-heading"><h2>{characterName}</h2><p>造型、图片需求与候选</p></header>
    {data && !!data.candidates.length && <div className="asset-adoption-summary">{adoptedCandidates.length ? <AssetAdoptionBadge count={adoptedCandidates.length} /> : <span className="asset-not-adopted">尚未采用图片</span>}<span>共 {data.candidates.length} 张图片</span><span className="asset-viewing-hint">蓝色背景 · 正在查看</span></div>}
    {recovery.pending && !busy && <div role="status" className="space-y-2"><p className="text-sm">上次保存的结果尚未确认，重试会核对同一次操作。</p><Button size="sm" onClick={() => void write(recovery.pending!)}>核对并重试素材操作</Button></div>}
    {compare.length > 0 && <div className="asset-compare-bar"><span>已选 {compare.length} 张用于对比</span><Button size="sm" variant="outline" disabled={locked || compare.length !== 2} onClick={() => { setOriginal(false); setViewer(compare); }}>比较已选两张</Button><Button size="sm" variant="ghost" onClick={() => setCompare([])}>清空选择</Button></div>}
    {error && <div role="alert" className="rounded-lg border border-rose-400/30 p-3 text-sm text-rose-300"><p>{error}</p><Button size="sm" variant="ghost" onClick={() => setRefresh(value => value + 1)}>重新读取人物素材</Button></div>}
    {!data && !error && <p role="status">正在读取人物资产…</p>}
    {data && !looks.length && <div className="asset-empty-state"><Icon name="assets" /><h3>还没有保存{characterName}的造型</h3><p>在 AI 客户端讨论并保存造型后，图片需求与候选会显示在这里。也可以直接切换其他人物。</p></div>}
    {data && !!looks.length && <div className="character-material-options">
      <div className="asset-look-options" role="group" aria-label="人物造型">{looks.map(look => {
        const adoptedCount = adoptedCandidates.filter(candidate => candidate.lookRef === look.lookRef).length;
        const imageCount = data.candidates.filter(candidate => candidate.lookRef === look.lookRef).length;
        return <button type="button" key={look.lookRef} data-adopted={adoptedCount > 0 || undefined} aria-pressed={selectedLook?.lookRef === look.lookRef} disabled={locked} onClick={() => { setLookRef(look.lookRef); setRequirementRef(''); setFileChoice(undefined); }}><strong>{look.name}</strong><small>第 {look.version} 版 · {imageCount} 张图片</small>{adoptedCount ? <AssetAdoptionBadge count={adoptedCount} /> : <span className="asset-not-adopted">{imageCount ? '未采用' : '暂无图片'}</span>}</button>;
      })}</div>
      {!!lookRequirements.length && <div className="asset-purpose-options" role="group" aria-label="图片用途">{lookRequirements.map(need => <button type="button" key={need.requirementRef} title={need.brief} aria-pressed={selectedRequirement?.requirementRef === need.requirementRef} disabled={locked} onClick={() => { setRequirementRef(need.requirementRef); setFileChoice(undefined); }}><span className="asset-purpose-copy"><strong>{purposeName[need.purpose]}</strong><small>{need.brief}</small></span><span>{data.candidates.filter(candidate => candidate.requirementRef === need.requirementRef).length} 张</span></button>)}</div>}
    </div>}
    {data && (selectedLook ? [selectedLook] : []).map(look => <article key={look.lookRef} className="asset-look space-y-5">{!selectedRequirement && <LookDetails look={look} />}
      {(selectedRequirement ? [selectedRequirement] : []).map(need => {
        const candidates = data.candidates.filter(item => item.requirementRef === need.requirementRef)
          .sort((a, b) => Number(currentAdoption(need.requirementRef) === b.candidateRef) - Number(currentAdoption(need.requirementRef) === a.candidateRef));
        const prompt = latest(data.prompts.filter(item => item.requirementRef === need.requirementRef));
        const needReview = data.requirementReviews.find(item => item.ref === need.requirementRef)?.reasons ?? [];
        return <section key={need.requirementRef} aria-label={`${purposeName[need.purpose]}候选`} className="asset-requirement asset-review-layout">
          <aside className="asset-context"><LookDetails look={look} /><details className="workspace-disclosure"><summary>图片需求与来源</summary><div><h4 className="font-medium">{purposeName[need.purpose]} · 需求第 {need.version} 版</h4><p className="mt-1 text-sm">{need.brief}</p><p className="mt-1 text-xs text-muted-foreground">来源：{need.source.kind === 'user' ? '用户' : 'AI 提案'} · {need.source.note}</p>{needReview.length > 0 && <p role="status" className="mt-2 text-sm text-amber-300">待复核：{needReview.map(reason => reasonName[reason]).join('、')}</p>}</div></details>
          {needReview.length > 0 && <p role="status" className="text-xs text-amber-300">当前图片需求需要复核。</p>}
          {prompt && <details className="rounded-md bg-muted/60 p-3 text-sm"><summary className="cursor-pointer font-medium">图片提示词 · 第 {prompt.version} 版 · {framingName[prompt.framing]}</summary><p className="mt-2 text-muted-foreground">重点：{prompt.focus}</p><p className="mt-2 whitespace-pre-wrap leading-6">{prompt.text}</p><p className="mt-2 text-xs text-muted-foreground">来源：{prompt.source.kind === 'user' ? '用户' : 'AI 提案'} · {prompt.source.note}</p>{data.promptReviews.some(item => item.ref === prompt.promptRef) && <p className="mt-2 text-amber-300">这版提示词需要复核。</p>}</details>}
          <details className="workspace-disclosure"><summary>导入图片候选</summary><div className="flex flex-wrap items-center gap-2"><ImageFilePicker label={`选择${purposeName[need.purpose]}图片`} fileName={fileChoice?.requirementRef === need.requirementRef ? fileChoice.file.name : undefined} disabled={locked} onFile={file => setFileChoice(file ? { requirementRef: need.requirementRef, file } : undefined)} /><Button variant="outline" disabled={locked || fileChoice?.requirementRef !== need.requirementRef || !!needReview.length} onClick={() => void upload(need.requirementRef)}>{busy ? '处理中…' : '导入为候选'}</Button></div></details></aside>
          <div className="asset-gallery-stage"><div className="section-title"><h4>{purposeName[need.purpose]}</h4><span>{candidates.some(candidate => currentAdoption(need.requirementRef) === candidate.candidateRef) ? '已采用 1 张 · ' : ''}共 {candidates.length} 张图片</span></div>
          {!candidates.length && <p className="text-sm text-muted-foreground">还没有图片候选。</p>}
          {!!candidates.length && <div className="asset-gallery-grid">{candidates.map(candidate => {
            const asset = assetByRef.get(candidate.assetRef); if (!asset) return null;
            const reasons = candidateReview(candidate.candidateRef);
            const adopted = currentAdoption(need.requirementRef) === candidate.candidateRef;
            return <article key={candidate.candidateRef} className="asset-candidate" data-adopted={adopted || undefined}>
              <button type="button" aria-label={`查看${candidateLabel(candidate.candidateRef)}原图`} className="asset-candidate-preview" onClick={() => { setOriginal(false); setViewer([candidate.candidateRef]); }}><img src={imageUrl(scopeRef, asset.assetRef)} alt={`${characterName}的${candidateLabel(candidate.candidateRef)}`} className="max-h-full max-w-full object-contain" />{adopted && <AssetAdoptionBadge overlay />}</button>
              <div className="asset-candidate-meta space-y-2 text-sm">
                <div className="asset-caption"><p>{candidateLabel(candidate.candidateRef)}</p>{adopted && <AssetAdoptionBadge />}{!!reasons.length && <span className="state-badge" data-state="review">待复核</span>}</div>
                <p className="asset-dimensions">{asset.width} × {asset.height}</p>
                <details className="asset-provenance"><summary>来源与版本</summary>                <p className="text-xs text-muted-foreground">{asset.width} × {asset.height} · {asset.source.kind === 'client_generated' ? `客户端生成${asset.source.client ? ` · ${asset.source.client}` : ''}` : '用户导入'}{asset.source.model ? ` · ${asset.source.model}` : ''}</p>
                {asset.source.note && <p className="text-xs text-muted-foreground">来源说明：{asset.source.note}</p>}
                {asset.reusedFrom && <p className="text-xs text-muted-foreground">从作品素材复用：{asset.reusedFrom.note} · <a href={`/?project=${encodeURIComponent(asset.reusedFrom.projectRef)}`} target="_blank" rel="noopener noreferrer" className="underline">查看来源作品</a></p>}
                <p className="text-xs text-muted-foreground">需求第 {candidate.requirementVersion} 版{candidate.promptVersion ? ` · 提示词第 ${candidate.promptVersion} 版` : ''}</p>
                {reasons.length > 0 && <p className="text-amber-300">{reasons.map(reason => reasonName[reason]).join('、')}</p>}
                </details>
                <div className="flex flex-wrap gap-2"><Button size="sm" variant="outline" aria-pressed={compare.includes(candidate.candidateRef)} onClick={() => selectCompare(candidate.candidateRef)}>{compare.includes(candidate.candidateRef) ? '取消对比' : '加入对比'}</Button>{reasons.length > 0 && <Button size="sm" variant="outline" disabled={locked} onClick={() => setReviewChoice({ candidateRef: candidate.candidateRef, note: '' })}>复核这张</Button>}<Button size="sm" disabled={locked || adopted || !!reasons.length} onClick={() => void write({ path: '/api/assets/adopt', input: { scopeRef, expectedMediaRevision: data.revision, idempotencyKey: crypto.randomUUID(), requirementRef: need.requirementRef, candidateRef: candidate.candidateRef } })}>{adopted ? '已采用' : '采用这张'}</Button><DeleteContent scopeRef={scopeRef} targets={[{ kind: 'character_image', ref: candidate.candidateRef }]} onChanged={() => setRefresh(value => value + 1)} /></div>
                {reviewChoice?.candidateRef === candidate.candidateRef && <div className="space-y-2 rounded-md border p-2"><label className="block text-xs font-medium" htmlFor={`review-${candidate.candidateRef}`}>对照当前设定后，说明为什么这张图仍可使用</label><textarea id={`review-${candidate.candidateRef}`} disabled={locked} value={reviewChoice.note} onChange={event => setReviewChoice({ candidateRef: candidate.candidateRef, note: event.target.value })} rows={3} maxLength={2000} className="w-full rounded-md border bg-background p-2 text-sm" /><div className="flex gap-2"><Button size="sm" disabled={locked || !reviewChoice.note.trim()} onClick={() => void write({ path: '/api/assets/review', input: { scopeRef, expectedMediaRevision: data.revision, idempotencyKey: crypto.randomUUID(), candidateRef: candidate.candidateRef, note: reviewChoice.note.trim() } })}>确认复核</Button><Button size="sm" variant="outline" onClick={() => setReviewChoice(undefined)}>取消</Button></div></div>}
              </div>
            </article>;
          })}</div>}</div>
        </section>;
      })}
      {!requirements.some(item => item.lookRef === look.lookRef) && <p className="text-sm text-muted-foreground">这套造型尚未保存具体图片需求。</p>}
    </article>)}
    <Dialog.Root open={viewer.length > 0} onOpenChange={open => { if (!open) setViewer([]); }}><Dialog.Portal><Dialog.Overlay className="fixed inset-0 z-40 bg-black/80" /><Dialog.Content className="fixed left-1/2 top-1/2 z-50 flex h-[94dvh] w-[96vw] max-w-[1800px] -translate-x-1/2 -translate-y-1/2 flex-col rounded-xl bg-background p-3 shadow-2xl sm:p-5"><div className="mb-3 flex flex-wrap items-center justify-between gap-3"><div><Dialog.Title className="font-semibold">{viewer.length === 2 ? '图片对比' : '查看原图'}</Dialog.Title><Dialog.Description className="text-sm text-muted-foreground">可以切换到实际像素大小查看细节。</Dialog.Description></div><div className="flex gap-2"><Button variant="outline" onClick={() => setOriginal(value => !value)}>{original ? '适合窗口' : '100% 原图'}</Button><Dialog.Close asChild><Button variant="outline">关闭</Button></Dialog.Close></div></div><div className={`grid min-h-0 flex-1 gap-3 overflow-y-auto ${viewer.length === 2 ? 'grid-cols-1 sm:grid-cols-2' : 'grid-cols-1'}`}>{viewer.map(ref => { const candidate = candidateByRef.get(ref); const asset = candidate && assetByRef.get(candidate.assetRef); if (!candidate || !asset) return null; return <div key={ref} className="flex min-h-48 flex-col overflow-hidden rounded-lg border"><div className="min-h-0 flex-1 overflow-auto bg-neutral-950 text-center"><img src={imageUrl(scopeRef, asset.assetRef)} alt={`${characterName}的${candidateLabel(ref)}原图`} className={original ? 'mx-auto max-w-none' : 'mx-auto h-full max-h-full max-w-full object-contain'} style={original ? { width: asset.width, height: asset.height } : undefined} /></div><div className="flex flex-wrap items-center justify-between gap-2 p-2 text-xs"><span>{candidateLabel(ref)} · {asset.width} × {asset.height} · {asset.source.kind === 'client_generated' ? '客户端生成' : '用户导入'}</span><a className="underline" href={imageUrl(scopeRef, asset.assetRef)} target="_blank" rel="noopener noreferrer">新标签打开原图</a></div></div>; })}</div></Dialog.Content></Dialog.Portal></Dialog.Root>
  </section>;
}

function LookDetails({ look }: { look: MediaReadOutput['looks'][number] }) {
  return <details className="asset-look-details"><summary>造型设定与来源</summary><div><h4>{look.name} · 第 {look.version} 版</h4><p>{look.description}</p><p>来源：{look.source.kind === 'user' ? '用户' : 'AI 提案'} · {look.source.note}</p></div></details>;
}
