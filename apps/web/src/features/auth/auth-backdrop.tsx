import { useEffect, useRef } from 'react';

export function AuthBackdrop() {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const context = canvas?.getContext('2d');
    if (!canvas || !context) return;
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
    let width = 0;
    let height = 0;
    let frame = 0;
    let elapsed = 0;
    let previous = 0;

    function draw(time: number) {
      if (!context || width === 0 || height === 0) return;
      const ctx = context;
      ctx.clearRect(0, 0, width, height);
      const columns = Math.max(4, Math.min(24, Math.ceil(width / 105)));
      const rows = Math.max(4, Math.min(16, Math.ceil(height / 105)));
      const cellWidth = width / columns;
      const cellHeight = height / rows;
      const points: { x: number; y: number; phase: number }[] = [];

      // Anchor nodes in every viewport cell so motion never leaves a corner empty.
      for (let row = 0; row <= rows; row++) {
        for (let column = 0; column <= columns; column++) {
          const phase = row * 7.13 + column * 3.79;
          points.push({
            x: column * cellWidth + (Math.sin(phase * 2) * .24 + Math.sin(time * .38 + phase) * .18) * cellWidth,
            y: row * cellHeight + (Math.cos(phase * 1.7) * .24 + Math.cos(time * .31 + phase) * .18) * cellHeight,
            phase,
          });
        }
      }

      const connect = (a: typeof points[number], b: typeof points[number], index: number) => {
        const pulse = (Math.sin(time * .55 + a.phase) + 1) / 2;
        ctx.lineWidth = 1;
        ctx.strokeStyle = `rgba(88, 181, 222, ${.16 + pulse * .16})`;
        ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
        if (index % 11 !== 0) return;

        const progress = (time * .28 + (index * .6180339) % 1) % 1;
        const tail = Math.max(0, progress - .24);
        const x = a.x + (b.x - a.x) * progress;
        const y = a.y + (b.y - a.y) * progress;
        const tx = a.x + (b.x - a.x) * tail;
        const ty = a.y + (b.y - a.y) * tail;
        const opacity = Math.min(1, progress * 8, (1 - progress) * 8);
        const trail = ctx.createLinearGradient(tx, ty, x, y);
        trail.addColorStop(0, 'rgba(115, 217, 255, 0)');
        trail.addColorStop(1, `rgba(173, 238, 255, ${opacity})`);
        ctx.strokeStyle = trail;
        ctx.lineWidth = 1.8;
        ctx.beginPath(); ctx.moveTo(tx, ty); ctx.lineTo(x, y); ctx.stroke();
        const glow = ctx.createRadialGradient(x, y, 0, x, y, 12);
        glow.addColorStop(0, `rgba(154, 234, 255, ${opacity * .8})`);
        glow.addColorStop(.18, `rgba(99, 209, 255, ${opacity * .4})`);
        glow.addColorStop(1, 'rgba(99, 209, 255, 0)');
        ctx.fillStyle = glow;
        ctx.fillRect(x - 12, y - 12, 24, 24);
      };

      let edge = 0;
      for (let row = 0; row <= rows; row++) {
        for (let column = 0; column <= columns; column++) {
          const index = row * (columns + 1) + column;
          const point = points[index]!;
          if (column < columns) connect(point, points[index + 1]!, edge++);
          if (row < rows) {
            connect(point, points[index + columns + 1]!, edge++);
            if (column < columns && (row + column) % 3 !== 0) {
              connect(point, points[index + columns + 2]!, edge++);
            }
          }
        }
      }

      for (let index = 0; index < points.length; index++) {
        const p = points[index]!;
        const pulse = (Math.sin(time * 1.1 + p.phase) + 1) / 2;
        ctx.fillStyle = `rgba(148, 226, 255, ${.45 + pulse * .45})`;
        ctx.beginPath(); ctx.arc(p.x, p.y, 1.3 + pulse * .8, 0, Math.PI * 2); ctx.fill();
        if (index % 7 === 0) {
          const ripple = (time * .25 + index * .137) % 1;
          ctx.lineWidth = 1;
          ctx.strokeStyle = `rgba(115, 217, 255, ${(1 - ripple) * .35})`;
          ctx.beginPath(); ctx.arc(p.x, p.y, 4 + ripple * 14, 0, Math.PI * 2); ctx.stroke();
        }
      }

      // Independent foreground dust adds depth without restricting the effect to a band.
      for (let i = 0; i < 90; i++) {
        const x = ((i * .61803398875) % 1) * width;
        const y = ((((i * .41421356237) % 1) * height - time * (3 + i % 4)) % height + height) % height;
        ctx.fillStyle = `rgba(165, 229, 250, ${.15 + (Math.sin(time + i) + 1) * .18})`;
        ctx.fillRect(x, y, i % 5 === 0 ? 2 : 1, i % 5 === 0 ? 2 : 1);
      }
    }

    function animate(now: number) {
      elapsed += previous ? Math.min((now - previous) / 1000, .05) : 0;
      previous = now;
      draw(elapsed);
      frame = window.requestAnimationFrame(animate);
    }

    function syncAnimation() {
      window.cancelAnimationFrame(frame);
      previous = 0;
      draw(elapsed);
      if (!motion.matches && !document.hidden) frame = window.requestAnimationFrame(animate);
    }

    function resize() {
      if (!canvas || !context) return;
      const rect = canvas.getBoundingClientRect();
      width = rect.width;
      height = rect.height;
      const ratio = Math.min(window.devicePixelRatio || 1, 1.5);
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(height * ratio);
      context.setTransform(ratio, 0, 0, ratio, 0, 0);
      syncAnimation();
    }

    const observer = new ResizeObserver(resize);
    observer.observe(canvas);
    motion.addEventListener('change', syncAnimation);
    document.addEventListener('visibilitychange', syncAnimation);
    resize();
    return () => {
      window.cancelAnimationFrame(frame);
      observer.disconnect();
      motion.removeEventListener('change', syncAnimation);
      document.removeEventListener('visibilitychange', syncAnimation);
    };
  }, []);

  return <canvas ref={canvasRef} className="auth-backdrop" aria-hidden="true" />;
}
