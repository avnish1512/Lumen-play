import React, { useEffect, useRef } from 'react';

interface Orb {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  color: string;
  alpha: number;
}

export const MenuBackdrop: React.FC = () => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    let width = (canvas.width = window.innerWidth);
    let height = (canvas.height = window.innerHeight);

    const palette = ['#00f0ff', '#ff2bd6', '#7b61ff'];
    const orbs: Orb[] = Array.from({ length: 28 }, (_, i) => ({
      x: Math.random() * width,
      y: Math.random() * height,
      vx: (Math.random() - 0.5) * 0.45,
      vy: -0.25 - Math.random() * 0.45,
      r: 1.5 + Math.random() * 2.8,
      color: palette[i % palette.length],
      alpha: 0.25 + Math.random() * 0.55,
    }));

    let rafId = 0;
    let phase = 0;

    const draw = () => {
      ctx.clearRect(0, 0, width, height);

      // Perspective neon floor grid in lower half
      const horizonY = height * 0.54;
      const vanishX = width * 0.5;
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, horizonY, width, height - horizonY);
      ctx.clip();

      const grad = ctx.createLinearGradient(0, horizonY, 0, height);
      grad.addColorStop(0, 'rgba(0, 240, 255, 0.02)');
      grad.addColorStop(1, 'rgba(255, 43, 214, 0.14)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, horizonY, width, height - horizonY);

      ctx.strokeStyle = 'rgba(0, 240, 255, 0.16)';
      ctx.lineWidth = 1;

      // Radiating perspective lines
      const cols = 18;
      for (let i = -cols; i <= cols; i++) {
        const bottomX = vanishX + (i / cols) * width * 1.45;
        ctx.beginPath();
        ctx.moveTo(vanishX, horizonY);
        ctx.lineTo(bottomX, height);
        ctx.stroke();
      }

      // Scrolling horizontal grid lines
      const rows = 12;
      for (let r = 0; r < rows; r++) {
        const raw = ((r / rows) + phase) % 1;
        const eased = raw * raw;
        const y = horizonY + eased * (height - horizonY);
        ctx.strokeStyle = `rgba(0, 240, 255, ${(0.06 + eased * 0.24).toFixed(3)})`;
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(width, y);
        ctx.stroke();
      }
      ctx.restore();

      // Horizon glow line
      const hGrad = ctx.createLinearGradient(0, 0, width, 0);
      hGrad.addColorStop(0, 'rgba(0,240,255,0)');
      hGrad.addColorStop(0.3, 'rgba(0,240,255,0.45)');
      hGrad.addColorStop(0.7, 'rgba(255,43,214,0.45)');
      hGrad.addColorStop(1, 'rgba(255,43,214,0)');
      ctx.strokeStyle = hGrad;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(0, horizonY);
      ctx.lineTo(width, horizonY);
      ctx.stroke();

      // Floating glowing particles
      for (const orb of orbs) {
        if (!prefersReduced) {
          orb.x += orb.vx;
          orb.y += orb.vy;
          if (orb.y < -10) {
            orb.y = height + 10;
            orb.x = Math.random() * width;
          }
          if (orb.x < -10) orb.x = width + 10;
          if (orb.x > width + 10) orb.x = -10;
        }
        ctx.save();
        ctx.globalAlpha = orb.alpha;
        ctx.shadowBlur = 14;
        ctx.shadowColor = orb.color;
        ctx.fillStyle = orb.color;
        ctx.beginPath();
        ctx.arc(orb.x, orb.y, orb.r, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      if (!prefersReduced) {
        phase = (phase + 0.0028) % 1;
        rafId = requestAnimationFrame(draw);
      }
    };

    draw();

    const onResize = () => {
      width = canvas.width = window.innerWidth;
      height = canvas.height = window.innerHeight;
      if (prefersReduced) draw();
    };
    window.addEventListener('resize', onResize);

    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', onResize);
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      style={{
        position: 'fixed',
        inset: 0,
        width: '100%',
        height: '100%',
        pointerEvents: 'none',
        zIndex: 0,
      }}
    />
  );
};
