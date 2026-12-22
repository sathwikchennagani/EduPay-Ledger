import { useEffect, useRef } from "react";
import { useTheme } from "./ThemeContext";

const LIGHT_PALETTE = [
  "rgba(13, 148, 136, 0.52)",  // teal
  "rgba(15, 41, 74, 0.36)",    // navy
  "rgba(37, 99, 235, 0.42)",   // blue
  "rgba(20, 184, 166, 0.48)",  // bright teal
  "rgba(99, 102, 241, 0.34)",  // indigo
];

const DARK_PALETTE = [
  "rgba(45, 212, 191, 0.72)",  // glowing teal
  "rgba(96, 165, 250, 0.62)",  // sky blue
  "rgba(129, 140, 248, 0.58)", // indigo
  "rgba(94, 234, 212, 0.65)",  // soft cyan
  "rgba(226, 232, 240, 0.42)", // starlight
];

/**
 * Antigravity-inspired interactive zero-gravity particle field background.
 * Tiny glowing dots & micro-dashes float gently upward, align softly toward
 * cursor movement, and smoothly repel/orbit around the pointer.
 * Adapts automatically to light and dark modes and honors prefers-reduced-motion.
 */
export function CursorBackground() {
  const canvasRef = useRef(null);
  const { theme } = useTheme();
  const themeRef = useRef(theme);

  useEffect(() => {
    themeRef.current = theme;
  }, [theme]);

  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return undefined;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return undefined;

    const canvas = canvasRef.current;
    if (!canvas) return undefined;
    const ctx = canvas.getContext("2d");
    if (!ctx) return undefined;

    const isCoarse = window.matchMedia("(pointer: coarse)").matches;
    let width = window.innerWidth;
    let height = window.innerHeight;
    let dpr = Math.min(window.devicePixelRatio || 1, 2);

    const resize = () => {
      width = window.innerWidth;
      height = window.innerHeight;
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();

    const targetCount = width < 640 ? 48 : width < 1024 ? 78 : 112;
    const particles = Array.from({ length: targetCount }, (_, i) => {
      const baseX = Math.random() * width;
      const baseY = Math.random() * height;
      const isDash = i % 3 === 0;
      return {
        x: baseX,
        y: baseY,
        vx: (Math.random() - 0.5) * 0.28,
        vy: -(0.18 + Math.random() * 0.34), // weightless upward antigravity drift
        size: isDash ? 1.5 + Math.random() * 1.1 : 1.4 + Math.random() * 1.9,
        dashLen: isDash ? 6 + Math.random() * 7 : 0,
        angle: Math.random() * Math.PI * 2,
        spin: (Math.random() - 0.5) * 0.012,
        colorIndex: i % LIGHT_PALETTE.length,
        phase: Math.random() * Math.PI * 2,
        depth: 0.45 + Math.random() * 0.75,
      };
    });

    const pointer = {
      x: width / 2,
      y: height / 2,
      smoothX: width / 2,
      smoothY: height / 2,
      active: false,
      radius: 170,
    };

    const handleMove = (e) => {
      if (isCoarse) return;
      pointer.x = e.clientX;
      pointer.y = e.clientY;
      pointer.active = true;
    };
    const handleLeave = () => {
      pointer.active = false;
    };

    let running = true;
    let rafId = 0;

    const handleVisibility = () => {
      running = !document.hidden;
      if (running && !rafId) {
        rafId = window.requestAnimationFrame(draw);
      }
    };

    window.addEventListener("resize", resize);
    window.addEventListener("pointermove", handleMove, { passive: true });
    document.addEventListener("mouseleave", handleLeave);
    document.addEventListener("visibilitychange", handleVisibility);

    let time = 0;

    const draw = () => {
      rafId = 0;
      if (!running) return;
      time += 0.016;
      const isDark = themeRef.current === "dark";
      const palette = isDark ? DARK_PALETTE : LIGHT_PALETTE;

      ctx.clearRect(0, 0, width, height);

      pointer.smoothX += (pointer.x - pointer.smoothX) * 0.1;
      pointer.smoothY += (pointer.y - pointer.smoothY) * 0.1;

      if (pointer.active && !isCoarse) {
        const outerGrad = ctx.createRadialGradient(
          pointer.smoothX,
          pointer.smoothY,
          0,
          pointer.smoothX,
          pointer.smoothY,
          290
        );
        if (isDark) {
          outerGrad.addColorStop(0, "rgba(45, 212, 191, 0.15)");
          outerGrad.addColorStop(0.45, "rgba(59, 130, 246, 0.08)");
          outerGrad.addColorStop(1, "rgba(7, 17, 31, 0)");
        } else {
          outerGrad.addColorStop(0, "rgba(20, 184, 166, 0.14)");
          outerGrad.addColorStop(0.45, "rgba(30, 58, 138, 0.06)");
          outerGrad.addColorStop(1, "rgba(243, 245, 248, 0)");
        }
        ctx.fillStyle = outerGrad;
        ctx.fillRect(0, 0, width, height);
      }

      for (let i = 0; i < particles.length; i += 1) {
        const p = particles[i];
        const wobbleX = Math.sin(time * 0.9 + p.phase) * 0.14 * p.depth;
        p.x += (p.vx + wobbleX) * p.depth;
        p.y += p.vy * p.depth;
        p.angle += p.spin;

        let boost = 0;
        if (pointer.active && !isCoarse) {
          const dx = p.x - pointer.smoothX;
          const dy = p.y - pointer.smoothY;
          const dist = Math.hypot(dx, dy);
          if (dist < pointer.radius && dist > 0.01) {
            const strength = 1 - dist / pointer.radius;
            const force = strength * strength * 2.4 * p.depth;
            p.x += (dx / dist) * force;
            p.y += (dy / dist) * force;
            p.angle = Math.atan2(dy, dx);
            boost = strength;
          }
        }

        if (p.y < -20) {
          p.y = height + 16;
          p.x = Math.random() * width;
        }
        if (p.x < -20) p.x = width + 16;
        if (p.x > width + 20) p.x = -16;

        const color = palette[p.colorIndex];
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.angle);
        ctx.globalAlpha = Math.min(1, 0.55 + boost * 0.45);
        ctx.fillStyle = color;
        ctx.strokeStyle = color;

        if (isDark && boost > 0.15) {
          ctx.shadowBlur = 10 * boost;
          ctx.shadowColor = color;
        }

        if (p.dashLen > 0) {
          const len = p.dashLen + boost * 9;
          ctx.lineWidth = p.size + boost * 0.9;
          ctx.lineCap = "round";
          ctx.beginPath();
          ctx.moveTo(-len * 0.5, 0);
          ctx.lineTo(len * 0.5, 0);
          ctx.stroke();
        } else {
          ctx.beginPath();
          ctx.arc(0, 0, p.size + boost * 1.4, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      }

      rafId = window.requestAnimationFrame(draw);
    };

    rafId = window.requestAnimationFrame(draw);

    return () => {
      running = false;
      if (rafId) window.cancelAnimationFrame(rafId);
      window.removeEventListener("resize", resize);
      window.removeEventListener("pointermove", handleMove);
      document.removeEventListener("mouseleave", handleLeave);
      document.removeEventListener("visibilitychange", handleVisibility);
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-0"
    />
  );
}
