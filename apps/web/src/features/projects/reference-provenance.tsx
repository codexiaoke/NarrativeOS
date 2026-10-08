import type { ProductionReadOutput } from '@narrativeos/contracts/production';

type ReferenceMedia = NonNullable<ProductionReadOutput['referenceMedia']>[number];

export function ReferenceProvenance({ asset }: { asset: ReferenceMedia }) {
  const origin = asset.reusedFrom
    ? asset.reusedFrom.collection === 'generated' ? '已生成视频复用' : '参考素材复用'
    : asset.source.kind === 'client_generated' ? '客户端生成' : '用户导入';
  return <>
    <p className="text-xs text-muted-foreground">{(asset.sizeBytes / 1024 / 1024).toFixed(1)} MB · {origin}</p>
    {asset.reusedFrom && <p className="text-xs text-muted-foreground">
      复用说明：{asset.reusedFrom.note} · <a className="underline" href={`/?project=${encodeURIComponent(asset.reusedFrom.projectRef)}`}>查看来源作品</a>
    </p>}
    {asset.reusedFrom?.sourceNeedsReview && <p className="text-xs text-amber-300">来源方案已变更，请核对这份参考仍适合当前用途。</p>}
  </>;
}
