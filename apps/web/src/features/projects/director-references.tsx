import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Popover } from 'radix-ui';
import { AssetLibraryReadOutputSchema, type LibraryAsset } from '@narrativeos/contracts/library';
import type { VideoPlanReadOutput } from '@narrativeos/contracts/production/director';
import { api } from '@/lib/api-client';
import { Button } from '@/components/ui/button';
import { Icon } from '@/components/ui/icon';
import { boundImageMetadata, referenceImageUrl } from './plan-reference-model';
import { subjectPictureAliases, type DirectorPlanRecord } from './director-model';

export type DirectorImage = { slotId: string; title: string; url: string; kind: string; purpose: string; pictureNumber: number | undefined; needsReview: boolean };
const purposes: Record<string, string> = { full_body: '全身参考', face_closeup: '脸部近景', side_profile: '侧脸参考', expression: '表情参考', outfit: '服装参考', action_pose: '动作姿态' };
export function useDirectorImages(scopeRef: string, plan: DirectorPlanRecord | undefined, details: VideoPlanReadOutput | undefined) {
  const [assets, setAssets] = useState<LibraryAsset[]>([]), [error, setError] = useState(''), [retry, setRetry] = useState(0);
  useEffect(() => {
    const controller = new AbortController(); setAssets([]); setError('');
    if (!plan?.references.length) return;
    void (async () => {
      const collected: LibraryAsset[] = [], seen = new Set<string>();
      let cursor: string | undefined, catalogVersion: string | undefined;
      do {
        const page = await api('/api/assets/library/read', { scopeRef, collections: ['character', 'studio'], ...(cursor ? { after: cursor } : {}), ...(catalogVersion ? { catalogVersion } : {}) }, AssetLibraryReadOutputSchema, controller.signal);
        if (catalogVersion && catalogVersion !== page.catalogVersion) throw new Error('素材目录发生变化，请重新读取。');
        collected.push(...page.assets); catalogVersion = page.catalogVersion; cursor = page.nextCursor ?? undefined;
        if (cursor && seen.has(cursor)) throw new Error('素材目录未能完整读取，请重试。');
        if (cursor) seen.add(cursor);
      } while (cursor && plan.references.some(reference => !boundImageMetadata(reference, collected)));
      if (!controller.signal.aborted) setAssets(collected);
    })().catch(error => { if (!controller.signal.aborted) setError(error instanceof Error ? error.message : '素材名称读取失败，仍可核对绑定原图。'); });
    return () => controller.abort();
  }, [scopeRef, plan?.planRef, plan?.version, retry]);
  const images: DirectorImage[] = (plan?.references ?? []).map((reference, index) => {
    const asset = boundImageMetadata(reference, assets), slot = details?.workflow?.imageSlots.find(row => row.slotId === reference.slotId);
    return { slotId: reference.slotId, title: asset?.title ?? slot?.label ?? `输入图 ${index + 1}`, url: referenceImageUrl(scopeRef, reference),
      kind: asset?.kind === 'character' || reference.source === 'character' ? '人物' : asset?.kind === 'scene' || slot?.role === 'scene' ? '场景' : asset?.kind === 'prop' || slot?.role === 'prop' ? '道具' : '输入图',
      purpose: asset ? purposes[asset.purpose] ?? asset.purpose : slot?.label ?? '本次生成的准确输入', pictureNumber: details?.imageBindings?.find(row => row.slotId === reference.slotId)?.pictureNumber,
      needsReview: asset?.needsReview ?? false };
  });
  return { images, error, reload: () => setRetry(value => value + 1) };
}

export function ReferenceImage({ image, className = '' }: { image: DirectorImage; className?: string }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [image.url]);
  return failed ? <span className="director-image-unavailable">原图暂不可读取</span>
    : <img loading="lazy" src={image.url} alt={image.title} className={className} onError={() => setFailed(true)} />;
}

export function ReferenceHover({ image, children, thumbnail = false, compact = false }: { image: DirectorImage; children?: ReactNode; thumbnail?: boolean; compact?: boolean }) {
  const [open, setOpen] = useState(false), pinned = useRef(false), timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const content = useRef<HTMLDivElement>(null);
  function cancelClose() { if (timer.current) clearTimeout(timer.current); }
  function reveal() { cancelClose(); setOpen(true); }
  function scheduleClose() { cancelClose(); timer.current = setTimeout(() => { if (!pinned.current && !content.current?.contains(document.activeElement)) setOpen(false); }, 180); }
  useEffect(() => () => cancelClose(), []);
  return <Popover.Root open={open} onOpenChange={value => { setOpen(value); if (!value) pinned.current = false; }}>
    <Popover.Trigger asChild><button type="button" className={`director-reference ${thumbnail ? 'director-reference-tile' : ''} ${compact ? 'director-reference-compact' : ''}`} aria-label={`预览${image.kind}：${image.title}`}
      onPointerEnter={reveal} onPointerLeave={scheduleClose} onFocus={reveal} onBlur={scheduleClose}
      onClick={event => { event.preventDefault(); pinned.current = !pinned.current; setOpen(pinned.current); }}>
      {thumbnail && <ReferenceImage image={image} />}<span>{children ?? image.title}</span>{!children && image.pictureNumber !== undefined && <small>图{image.pictureNumber}</small>}
    </button></Popover.Trigger>
    <Popover.Portal><Popover.Content ref={content} className="director-reference-popover" side="left" sideOffset={8} collisionPadding={12}
      onPointerEnter={cancelClose} onPointerLeave={scheduleClose} onFocus={cancelClose} onBlur={scheduleClose}
      onOpenAutoFocus={event => event.preventDefault()} onCloseAutoFocus={event => event.preventDefault()}>
      <header><div><strong>{image.title}</strong><small>{image.kind}{image.pictureNumber !== undefined ? ` · Picture ${image.pictureNumber}` : ''} · 实际绑定输入</small></div><Popover.Close asChild><Button size="icon-sm" variant="ghost" aria-label="关闭图片预览"><Icon name="close" /></Button></Popover.Close></header>
      <ReferenceImage image={image} /><p>{image.purpose}</p>{image.needsReview && <p>该素材已有复核提醒，当前显示原绑定图片。</p>}
      <a href={image.url} target="_blank" rel="noopener noreferrer">查看完整原图</a>
    </Popover.Content></Popover.Portal>
  </Popover.Root>;
}

export function BoundPrompt({ text, definitions = text, images }: { text: string; definitions?: string; images: DirectorImage[] }) {
  const subjects = subjectPictureAliases(definitions);
  return <div className="director-prompt-text">{text.split(/(<(?:Picture|Subject) \d+>|@(?:图像|图片|image)\s*\d+)/gi).map((part, index) => {
    const token = /^<(Picture|Subject) (\d+)>$/.exec(part);
    const seedance = /^@(?:图像|图片|image)\s*(\d+)$/i.exec(part);
    const number = seedance ? Number(seedance[1]) : token ? token[1] === 'Picture' ? Number(token[2]) : subjects.get(Number(token[2])) : undefined;
    const image = number === undefined ? undefined : images.find(image => image.pictureNumber === number);
    return image ? <ReferenceHover key={index} image={image}><span>{image.title}</span><small>{part}</small></ReferenceHover> : part;
  })}</div>;
}
