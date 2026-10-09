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
  return <details className="rounded-md border bg-background p-2" onToggle={event => setOpened(event.currentTarget.open)}><summary className="cursor-pointer text-xs font-medium">本方案实际参考 · {plan.references.length}张图片 · {plan.mediaReferences?.length ?? 0}份音视频</summary>
    {opened && <div className="mt-3 space-y-3"><p className="text-xs text-muted-foreground">按这版方案保存的绑定展示，用于核对本次生成输入。</p>{loading && <p role="status" className="text-xs">正在读取素材名称…</p>}{error && <p role="alert" className="text-xs text-destructive">{error}</p>}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{plan.references.map((reference, index) => {
        const metadata = boundImageMetadata(reference, assets), slot = workflow?.imageSlots.find(row => row.slotId === reference.slotId), title = metadata?.title ?? `参考图片${index + 1}`;
        const url = referenceImageUrl(scopeRef, reference);
        return <figure key={reference.slotId} className="space-y-2 rounded border p-2"><figcaption className="text-xs"><p className="font-medium">{slot?.label ?? `图片输入${index + 1}`} · {title}</p><p>{reference.source === 'character' ? '人物参考' : '场景、道具或分镜参考'}{metadata?.needsReview ? ' · 素材需复核' : ''}</p></figcaption>
          {failedImages.includes(reference.slotId) ? <p role="status" className="text-xs">参考图暂不可读取，绑定记录仍可核对。</p> : <a href={url} target="_blank" rel="noopener noreferrer"><img src={url} alt={title} className="h-40 w-full rounded bg-muted object-contain" onError={() => setFailedImages(rows => [...rows, reference.slotId])} /></a>}
          <details className="text-xs"><summary>查看绑定记录</summary><p className="break-all">槽位：{reference.slotId} · 文件指纹：{reference.sha256}</p>{slot && <p>输入：节点{slot.port.nodeId} · {slot.port.inputName}</p>}</details>
        </figure>;
      })}</div>
      {(plan.mediaReferences ?? []).map((reference, index) => {
        const asset = data.referenceMedia?.find(row => row.assetRef === reference.assetRef && row.sha256 === reference.sha256), slot = workflow?.referenceMediaSlots?.find(row => row.slotId === reference.slotId);
        const url = `/api/production/reference/${encodeURIComponent(reference.assetRef)}?scopeRef=${encodeURIComponent(scopeRef)}`;
        return <figure key={reference.slotId} className="space-y-2 rounded border p-2"><figcaption className="text-xs font-medium">{slot?.label ?? `音视频输入${index + 1}`} · {asset?.label ?? '已绑定参考'}</figcaption>{reference.kind === 'video' ? <video controls preload="metadata" src={url} className="max-h-60 w-full rounded bg-black" /> : <audio controls preload="metadata" src={url} className="w-full" />}{asset && <ReferenceProvenance asset={asset} />}<details className="text-xs"><summary>查看绑定记录</summary><p className="break-all">槽位：{reference.slotId} · 文件指纹：{reference.sha256}</p></details></figure>;
      })}
      {!plan.references.length && !plan.mediaReferences?.length && <p className="text-xs text-muted-foreground">这版方案没有绑定参考素材。</p>}
    </div>}
  </details>;
}
