import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { IconCloseOutline16 } from '../../primitives/index.ts';
import css from './MessageImages.module.css';

export interface DshMessageImage {
  id: string;
  name: string;
  previewUrl: string;
  width: number;
  height: number;
}

/** DSH message-image gallery for already authorized Renderer image URLs. */
export function DshMessageImages({
  images,
  align,
}: {
  images: readonly DshMessageImage[];
  align: 'start' | 'end';
}) {
  const [open, setOpen] = useState<DshMessageImage | null>(null);
  if (images.length === 0) return null;
  const variant = images.length === 1 ? 'single' : 'tile';
  return (
    <>
      <div className={css.gallery} data-align={align}>
        {images.map((image) => (
          <MessageImage
            image={image}
            key={image.id}
            onOpen={() => {
              setOpen(image);
            }}
            variant={variant}
          />
        ))}
      </div>
      {open !== null && (
        <MessageImageLightbox
          image={open}
          onClose={() => {
            setOpen(null);
          }}
        />
      )}
    </>
  );
}

function MessageImage({
  image,
  onOpen,
  variant,
}: {
  image: DshMessageImage;
  onOpen(): void;
  variant: 'single' | 'tile';
}) {
  const fit = useMemo(
    () => (variant === 'single' ? singleFit(image) : undefined),
    [image, variant],
  );
  return (
    <button
      aria-label={`${image.name}，点击查看原图`}
      className={css.frame}
      data-variant={variant}
      onClick={onOpen}
      style={fit === undefined ? undefined : { width: fit.width, height: fit.height }}
      title="查看原图"
      type="button"
    >
      <img
        alt={image.name}
        src={image.previewUrl}
        style={fit === undefined ? undefined : { objectPosition: fit.objectPosition }}
      />
    </button>
  );
}

function MessageImageLightbox({ image, onClose }: { image: DshMessageImage; onClose(): void }) {
  const closeRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    closeRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [onClose]);
  return createPortal(
    <div aria-label="原图预览" aria-modal="true" className={css.backdrop} role="dialog">
      <button aria-label="关闭原图预览" className={css.mask} onClick={onClose} type="button" />
      <img alt={image.name} className={css.lightboxImage} src={image.previewUrl} />
      <button
        aria-label="关闭原图预览"
        className={css.close}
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

function singleFit(image: Pick<DshMessageImage, 'width' | 'height'>): {
  width: number;
  height: number;
  objectPosition: string;
} {
  const natural = image.width / image.height;
  const ratio = Math.min(4, Math.max(0.25, natural));
  const box =
    ratio >= 1 ? { width: 240, height: 240 / ratio } : { width: 240 * ratio, height: 240 };
  const scale = Math.min(1, image.width / box.width, image.height / box.height);
  return {
    width: Math.max(1, Math.round(box.width * scale)),
    height: Math.max(1, Math.round(box.height * scale)),
    objectPosition: natural < 0.25 ? 'center top' : natural > 4 ? 'left center' : 'center',
  };
}
