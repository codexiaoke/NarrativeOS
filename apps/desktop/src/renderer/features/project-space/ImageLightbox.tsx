import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import css from './ImageLightbox.module.css';

/** A window-level viewer; thumbnail styles must never constrain the image here. */
export function ImageLightbox({
  src,
  label,
  onClose,
}: {
  readonly src: string;
  readonly label: string;
  readonly onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; y: number; left: number; top: number } | null>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [viewport, setViewport] = useState({ width: 1, height: 1 });
  const [zoom, setZoom] = useState<number | null>(null);
  const fit = size.width ? Math.min(viewport.width / size.width, viewport.height / size.height) : 1;
  const scale = zoom ?? fit;
  const scaleRef = useRef(scale);
  useEffect(() => {
    scaleRef.current = scale;
  }, [scale]);
  const changeZoom = (factor: number) =>
    setZoom(Math.min(16, Math.max(0.05, scaleRef.current * factor)));

  useEffect(() => {
    dialog.current?.showModal();
    const element = stage.current!;
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setViewport({ width: entry.contentRect.width, height: entry.contentRect.height });
    });
    observer.observe(element);
    const wheel = (event: WheelEvent) => {
      event.preventDefault();
      setZoom(Math.min(16, Math.max(0.05, scaleRef.current * Math.exp(-event.deltaY * 0.002))));
    };
    element.addEventListener('wheel', wheel, { passive: false });
    return () => {
      observer.disconnect();
      element.removeEventListener('wheel', wheel);
    };
  }, []);

  return createPortal(
    <dialog
      ref={dialog}
      className={css.viewer}
      aria-label={`查看图片：${label}`}
      onCancel={onClose}
      onKeyDown={(event) => {
        if (event.key === '+' || event.key === '=') changeZoom(1.25);
        if (event.key === '-') changeZoom(0.8);
        if (event.key === '0') setZoom(null);
      }}
    >
      <header className={css.toolbar}>
        <strong>{label}</strong>
        <div>
          <button type="button" aria-label="缩小图片" onClick={() => changeZoom(0.8)}>
            −
          </button>
          <span>{Math.round(scale * 100)}%</span>
          <button type="button" aria-label="放大图片" onClick={() => changeZoom(1.25)}>
            ＋
          </button>
          <button type="button" onClick={() => setZoom(1)}>
            原尺寸 100%
          </button>
          <button type="button" onClick={() => setZoom(null)}>
            适应窗口
          </button>
          <button type="button" onClick={onClose}>
            关闭
          </button>
        </div>
      </header>
      <div
        ref={stage}
        className={css.stage}
        onPointerDown={(event) => {
          if (event.button !== 0) return;
          const element = event.currentTarget;
          drag.current = {
            x: event.clientX,
            y: event.clientY,
            left: element.scrollLeft,
            top: element.scrollTop,
          };
          element.setPointerCapture(event.pointerId);
        }}
        onPointerMove={(event) => {
          if (!drag.current) return;
          event.currentTarget.scrollLeft = drag.current.left + drag.current.x - event.clientX;
          event.currentTarget.scrollTop = drag.current.top + drag.current.y - event.clientY;
        }}
        onPointerUp={() => {
          drag.current = null;
        }}
        onPointerCancel={() => {
          drag.current = null;
        }}
      >
        <div
          className={css.canvas}
          style={{
            width: Math.max(viewport.width, size.width * scale),
            height: Math.max(viewport.height, size.height * scale),
          }}
        >
          <img
            src={src}
            alt={`${label}大图`}
            draggable={false}
            style={{
              width: size.width ? size.width * scale : undefined,
              height: size.height ? size.height * scale : undefined,
            }}
            onDoubleClick={() => setZoom(zoom === null ? 1 : null)}
            onLoad={(event) =>
              setSize({
                width: event.currentTarget.naturalWidth,
                height: event.currentTarget.naturalHeight,
              })
            }
          />
        </div>
      </div>
      <footer>
        {size.width > 0 && `${size.width} × ${size.height} · `}滚轮缩放 · 拖动查看 · 双击切换原尺寸
        · Esc 关闭
      </footer>
    </dialog>,
    document.body,
  );
}
