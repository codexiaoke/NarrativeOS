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
      if (!context) return;
      const ctx = context;
      ctx.clearRect(0, 0, width, height);
      const amplitude = Math.min(190, height * .24);
      const rows = width < 640 ? 9 : 15;
      const columns = Math.max(35, Math.min(100, Math.round(width / 16)));
      const point = (u: number, row: number) => {
        const x = u * (width + 100) - 50;
        const depth = row / (rows - 1) - .5;
        const phase = u * 6.4 - time * .45;
        return {
          x,
          y: height * .53 + Math.sin(phase) * amplitude + depth * (150 + Math.cos(u * 5 - time * .22) * 100) - (u - .5) * height * .22,
        };
      };

      // A perspective floor gives the moving mesh a stable sense of depth.
      const horizon = height * .73;
      ctx.strokeStyle = 'rgba(83, 177, 213, .12)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let column = -12; column <= 12; column++) {
        ctx.moveTo(width / 2 + column * 30, horizon);
        ctx.lineTo(width / 2 + column * 150, height);
      }
      for (let row = 1; row <= 8; row++) {
        const y = horizon + Math.pow(row / 8, 2) * (height - horizon);
        ctx.moveTo(0, y);
        ctx.lineTo(width, y);
      }
      ctx.stroke();

      // Deterministic positions avoid particles jumping when the viewport changes.
      for (let i = 0; i < 65; i++) {
        const x = ((i * .61803398875) % 1) * width;
        const y = (((i * .41421356237) % 1) * height - time * (2 + i % 4) % height + height) % height;
        const alpha = .2 + (Math.sin(time * 1.2 + i) + 1) * .18;
        ctx.fillStyle = `rgba(143, 220, 250, ${alpha})`;
        ctx.fillRect(x, y, i % 7 === 0 ? 2 : 1, i % 7 === 0 ? 2 : 1);
      }

      // The cyan mesh spans the viewport; its center sits behind the opaque form.
      for (let row = 0; row < rows; row++) {
        ctx.beginPath();
        for (let column = 0; column <= columns; column++) {
          const p = point(column / columns, row);
          if (column === 0) ctx.moveTo(p.x, p.y);
          else ctx.lineTo(p.x, p.y);
        }
        ctx.strokeStyle = row % 4 === 0 ? 'rgba(89, 207, 249, .38)' : 'rgba(66, 162, 204, .21)';
        ctx.stroke();
      }
      for (let column = 0; column <= columns; column++) {
        const u = column / columns;
        if (column % 3 === 0) {
          ctx.beginPath();
          for (let row = 0; row < rows; row++) {
            const p = point(u, row);
            if (row === 0) ctx.moveTo(p.x, p.y);
            else ctx.lineTo(p.x, p.y);
          }
          ctx.strokeStyle = 'rgba(93, 184, 221, .17)';
          ctx.stroke();
        }
        for (let row = 0; row < rows; row++) {
          const p = point(u, row);
          const pulse = (Math.sin(u * 12 - time * 1.8 + row * .24) + 1) / 2;
          ctx.fillStyle = `rgba(125, 218, 255, ${.24 + pulse * .52})`;
          ctx.beginPath();
          ctx.arc(p.x, p.y, .8 + pulse * .7, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // Brighter signals travel along separate strands, making motion immediately visible.
      for (let signal = 0; signal < 6; signal++) {
        const progress = (time * .075 + signal / 6) % 1;
        const row = (signal * 3) % rows;
        for (let segment = 0; segment < 16; segment++) {
          const u = progress - segment * .004;
          if (u < 0) continue;
          const a = point(u, row);
          const b = point(Math.max(0, u - .004), row);
          ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y);
          ctx.lineWidth = 2;
          ctx.strokeStyle = `rgba(163, 237, 255, ${(1 - segment / 16) * .85})`;
          ctx.stroke();
        }
        const head = point(progress, row);
        const glow = ctx.createRadialGradient(head.x, head.y, 0, head.x, head.y, 18);
        glow.addColorStop(0, 'rgba(145, 232, 255, .65)');
        glow.addColorStop(.2, 'rgba(80, 202, 255, .3)');
        glow.addColorStop(1, 'rgba(80, 202, 255, 0)');
        ctx.fillStyle = glow;
        ctx.fillRect(head.x - 18, head.y - 18, 36, 36);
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
