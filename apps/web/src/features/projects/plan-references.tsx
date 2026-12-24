import { useEffect, useState } from 'react';
import type { ProductionReadOutput } from '@narrativeos/contracts/production';
import { AssetLibraryReadOutputSchema, type LibraryAsset } from '@narrativeos/contracts/library';
import { api } from '@/lib/api-client';
import { boundImageMetadata, referenceImageUrl } from './plan-reference-model';
import { ReferenceProvenance } from './reference-provenance';
export function PlanReferences({ scopeRef, plan, data }: { scopeRef: string; plan: ProductionReadOutput['plans'][number]; data: ProductionReadOutput }) {
  const [opened, setOpened] = useState(false), [assets, setAssets] = useState<LibraryAsset[]>([]), [loading, setLoading] = useState(false), [error, setError] = useState('');
  const [failedImages, setFailedImages] = useState<string[]>([]);
  const workflow = data.workflows.find(row => row.workflowRef === plan.workflowRef && row.version === plan.workflowVersion);
  useEffect(() => {
    if (!opened || !plan.references.length) return;
    const controller = new AbortController(); setLoading(true); setError('');
    void (async () => {
      let page = await api('/api/assets/library/read', { scopeRef, collections: ['character', 'studio'] }, AssetLibraryReadOutputSchema, controller.signal);
      const collected = [...page.assets];
      while (page.nextCursor && plan.references.some(reference => !boundImageMetadata(reference, collected))) {
        page = await api('/api/assets/library/read', { scopeRef, collections: ['character', 'studio'], catalogVersion: page.catalogVersion, after: page.nextCursor }, AssetLibraryReadOutputSchema, controller.signal);
        collected.push(...page.assets);
      }
      if (!controller.signal.aborted) setAssets(collected);
    })().catch(error => { if (!controller.signal.aborted) setError(error instanceof Error ? error.message : '无法读取参考素材名称。'); }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [opened, scopeRef, plan.planRef, plan.version]);
  return <details className="rounded-md border bg-background p-2" onToggle={event => setOpened(event.currentTarget.open)}><summary className="cursor-pointer text-xs font-medium">本方案实际参考 · {plan.references.length}张图片 · {plan.mediaReferences?.length ?? 0}份音视频{plan.continuation ? ' · 1份潜空间上下文' : ''}</summary>
    {opened && <div className="mt-3 space-y-3"><p className="text-xs text-muted-foreground">按这版方案保存的实际绑定展示，历史记录保留。新生成的图片参考只用独立人物、道具和无人场景，禁止人物构图、分镜及视频抽帧；动作与机位写入提示。上段视频参考不等于潜空间续接。</p>{loading && <p role="status" className="text-xs">正在读取素材名称…</p>}{error && <p role="alert" className="text-xs text-destructive">{error}</p>}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{plan.references.map((reference, index) => {
        const metadata = boundImageMetadata(reference, assets), slot = workflow?.imageSlots.find(row => row.slotId === reference.slotId), title = metadata?.title ?? `参考图片${index + 1}`;
        const url = referenceImageUrl(scopeRef, reference);
        const purpose = slot?.role === 'storyboard' ? '已登记分镜槽（不用于新生成）' : slot?.role === 'character' || slot?.role === 'scene' || slot?.role === 'prop' ? '公共视觉基准' : '图片参考';
        return <figure key={reference.slotId} className="space-y-2 rounded border p-2"><figcaption className="text-xs"><p className="font-medium">{slot?.label ?? `图片输入${index + 1}`} · {title}</p><p>{purpose} · {reference.source === 'character' ? '人物参考' : '已保存视觉素材'}{metadata?.needsReview ? ' · 素材需复核' : ''}</p></figcaption>
          {failedImages.includes(reference.slotId) ? <p role="status" className="text-xs">参考图暂不可读取，绑定记录仍可核对。</p> : <a href={url} target="_blank" rel="noopener noreferrer"><img src={url} alt={title} className="h-40 w-full rounded bg-muted object-contain" onError={() => setFailedImages(rows => [...rows, reference.slotId])} /></a>}
          <details className="text-xs"><summary>查看绑定记录</summary><p className="break-all">槽位：{reference.slotId} · 文件指纹：{reference.sha256}</p>{slot && <p>输入：节点{slot.port.nodeId} · {slot.port.inputName}</p>}</details>
        </figure>;
      })}</div>
      {(plan.mediaReferences ?? []).map((reference, index) => {
        const asset = data.referenceMedia?.find(row => row.assetRef === reference.assetRef && row.sha256 === reference.sha256), slot = workflow?.referenceMediaSlots?.find(row => row.slotId === reference.slotId);
        const url = `/api/production/reference/${encodeURIComponent(reference.assetRef)}?scopeRef=${encodeURIComponent(scopeRef)}`;
        return <figure key={reference.slotId} className="space-y-2 rounded border p-2"><figcaption className="text-xs font-medium">{slot?.label ?? `音视频输入${index + 1}`} · {asset?.label ?? '已绑定参考'}</figcaption><p className="text-xs text-muted-foreground">{reference.kind === 'video' && asset?.reusedFrom?.collection === 'generated' ? '已生成画面作为动态参考，经原图视频输入读取。' : reference.kind === 'audio' ? '声音参考，经原图音频输入读取。' : '视频参考，经原图视频输入读取。'}</p>{reference.kind === 'video' ? <video controls preload="metadata" src={url} className="max-h-60 w-full rounded bg-black" /> : <audio controls preload="metadata" src={url} className="w-full" />}{asset && <ReferenceProvenance asset={asset} />}<details className="text-xs"><summary>查看绑定记录</summary><p className="break-all">槽位：{reference.slotId} · 文件指纹：{reference.sha256}</p></details></figure>;
      })}
      {plan.continuation && <div className="rounded border p-2 text-xs"><p className="font-medium">动态上下文 · 已绑定源候选潜空间</p><p>源方案第{plan.continuation.sourcePlanVersion}版 · 从原片{plan.continuation.sourceEndSeconds - plan.continuation.contextSeconds}秒到{plan.continuation.sourceEndSeconds}秒</p><p className="break-all">文件指纹：{plan.continuation.sha256}</p><p>{plan.continuation.note}</p></div>}
      {!plan.references.length && !plan.mediaReferences?.length && <p className="text-xs text-muted-foreground">这版方案没有绑定参考素材。</p>}
    </div>}
  </details>;
}
