import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import clsx from 'clsx';
import {
  IconChevronLeftOutline14,
  IconChevronRightOutline14,
  IconCloseFill14,
  IconCloseOutline16,
} from '../../primitives/index.ts';
import css from './ComposerAttachments.module.css';

export interface DshDraftImage {
  id: string;
  name: string;
  previewUrl: string;
}

export interface DshComposerAttachmentsProps {
  attachments: readonly DshDraftImage[];
  canAcceptDrop: boolean;
  onAddImages(files: readonly File[]): void;
  onRemoveImage(id: string): void;
}

const WHEEL_LINE_PX = 16;

/** DSH attachment rail, viewport drop target, and original-image preview. */
export function DshComposerAttachments({
  attachments,
  canAcceptDrop,
  onAddImages,
  onRemoveImage,
}: DshComposerAttachmentsProps) {
  const railRef = useRef<HTMLDivElement>(null);
  const countRef = useRef<number | null>(null);
  const dragDepth = useRef(0);
  const [edges, setEdges] = useState({ left: false, right: false });
  const [dragActive, setDragActive] = useState(false);
  const [preview, setPreview] = useState<DshDraftImage | null>(null);

  const updateEdges = useCallback(() => {
    const rail = railRef.current;
    if (rail === null) return;
    const left = rail.scrollLeft > 1;
    const right = rail.scrollLeft < rail.scrollWidth - rail.clientWidth - 1;
    setEdges((current) =>
      current.left === left && current.right === right ? current : { left, right },
    );
  }, []);

  useLayoutEffect(() => {
    const grew = countRef.current !== null && attachments.length > countRef.current;
    countRef.current = attachments.length;
    const rail = railRef.current;
    if (rail === null) return;
    if (grew) rail.scrollLeft = rail.scrollWidth - rail.clientWidth;
    updateEdges();
  }, [attachments.length, updateEdges]);

  useEffect(() => {
    if (preview !== null && !attachments.some((image) => image.id === preview.id)) setPreview(null);
  }, [attachments, preview]);

  useEffect(() => {
    const rail = railRef.current;
    if (rail === null) return;
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(updateEdges);
    observer?.observe(rail);
    const handleWheel = (event: WheelEvent): void => {
      if (event.deltaY === 0) return;
      const scale =
        event.deltaMode === WheelEvent.DOM_DELTA_LINE
          ? WHEEL_LINE_PX
          : event.deltaMode === WheelEvent.DOM_DELTA_PAGE
            ? rail.clientWidth
            : 1;
      event.preventDefault();
      rail.scrollBy({
        left:
          event.deltaX !== 0
            ? event.deltaX * scale
            : Math.sign(event.deltaY) * Math.min(Math.abs(event.deltaY) * scale, 60),
        behavior: 'auto',
      });
    };
    rail.addEventListener('wheel', handleWheel, { passive: false });
    return () => {
      observer?.disconnect();
      rail.removeEventListener('wheel', handleWheel);
    };
  }, [updateEdges]);

  useEffect(() => {
    const fileTransfer = (event: DragEvent): DataTransfer | null => {
      const transfer = event.dataTransfer;
      return transfer !== null && transfer.types.includes('Files') ? transfer : null;
    };
    const reset = (): void => {
      dragDepth.current = 0;
      setDragActive(false);
    };
    const enter = (event: DragEvent): void => {
      if (fileTransfer(event) === null) return;
      event.preventDefault();
      dragDepth.current += 1;
      setDragActive(true);
    };
    const over = (event: DragEvent): void => {
      const transfer = fileTransfer(event);
      if (transfer === null) return;
      event.preventDefault();
      transfer.dropEffect = canAcceptDrop ? 'copy' : 'none';
    };
    const leave = (event: DragEvent): void => {
      if (fileTransfer(event) === null) return;
      dragDepth.current = Math.max(0, dragDepth.current - 1);
      if (dragDepth.current === 0) setDragActive(false);
    };
    const drop = (event: DragEvent): void => {
      const transfer = fileTransfer(event);
      if (transfer === null) return;
      event.preventDefault();
      reset();
      if (canAcceptDrop) onAddImages([...transfer.files]);
    };
    document.addEventListener('dragenter', enter);
    document.addEventListener('dragover', over);
    document.addEventListener('dragleave', leave);
    document.addEventListener('drop', drop);
    window.addEventListener('dragend', reset);
    return () => {
      document.removeEventListener('dragenter', enter);
      document.removeEventListener('dragover', over);
      document.removeEventListener('dragleave', leave);
      document.removeEventListener('drop', drop);
      window.removeEventListener('dragend', reset);
    };
  }, [canAcceptDrop, onAddImages]);

  const items = useMemo(
    () =>
      attachments.map((image) => ({
        ...image,
        removeLabel: `移除图片 ${image.name}`,
      })),
    [attachments],
  );

  const page = (direction: -1 | 1): void => {
    const rail = railRef.current;
    if (rail === null) return;
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    rail.scrollBy({
      left: direction * Math.max(rail.clientWidth - 64, 200),
      behavior: reduced ? 'auto' : 'smooth',
    });
  };

  return (
    <>
      {dragActive &&
        createPortal(
          <div className={css.dropMask} role="status">
            <div className={css.dropTitle}>
              {canAcceptDrop ? '拖放图片到这里' : '当前模型不支持图片'}
            </div>
            {canAcceptDrop && (
              <div className={css.dropDescription}>
                支持 PNG、JPEG、WebP、GIF，单张不超过 3.5 MB
              </div>
            )}
          </div>,
          document.body,
        )}
      {items.length > 0 && (
        <div className={css.root}>
          {edges.left && (
            <button
              aria-label="向左查看更多图片"
              className={clsx(css.arrow, css.arrowLeft)}
              onClick={() => {
                page(-1);
              }}
              type="button"
            >
              <IconChevronLeftOutline14 />
            </button>
          )}
          <div
            aria-label="待发送图片"
            className={css.rail}
            onScroll={updateEdges}
            ref={railRef}
            role="group"
          >
            {items.map((item) => (
              <div className={css.item} key={item.id}>
                <button
                  className={css.thumbnail}
                  onClick={() => {
                    setPreview(item);
                  }}
                  title="查看原图"
                  type="button"
                >
                  <img alt={item.name} src={item.previewUrl} />
                </button>
                <button
                  aria-label={item.removeLabel}
                  className={css.remove}
                  onClick={() => {
                    onRemoveImage(item.id);
                  }}
                  type="button"
                >
                  <IconCloseFill14 size={12} />
                </button>
              </div>
            ))}
          </div>
          {edges.right && (
            <button
              aria-label="向右查看更多图片"
              className={clsx(css.arrow, css.arrowRight)}
              onClick={() => {
                page(1);
              }}
              type="button"
            >
              <IconChevronRightOutline14 />
            </button>
          )}
        </div>
      )}
      {preview !== null && (
        <ImagePreview
          image={preview}
          onClose={() => {
            setPreview(null);
          }}
        />
      )}
    </>
  );
}

function ImagePreview({ image, onClose }: { image: DshDraftImage; onClose(): void }) {
  const closeRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    closeRef.current?.focus();
    const keydown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', keydown);
    return () => {
      window.removeEventListener('keydown', keydown);
    };
  }, [onClose]);
  return createPortal(
    <div aria-label="图片预览" aria-modal="true" className={css.lightbox} role="dialog">
      <button
        aria-label="关闭图片预览"
        className={css.lightboxMask}
        onClick={onClose}
        type="button"
      />
      <img alt={image.name} className={css.lightboxImage} src={image.previewUrl} />
      <button
        aria-label="关闭图片预览"
        className={css.lightboxClose}
        onClick={onClose}
        ref={closeRef}
        type="button"
      >
        <IconCloseOutline16 />
      </button>
    </div>,
    document.body,
  );
}
