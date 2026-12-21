import { useEffect, useState } from "react";

/**
 * Subtle count-up animation for integer dashboard KPIs.
 * Respects prefers-reduced-motion and never blocks rendering or payments.
 */
export function useCountUp(target, durationMs = 450) {
  const numericTarget = Number.isFinite(Number(target)) ? Number(target) : 0;
  const [display, setDisplay] = useState(numericTarget);

  useEffect(() => {
    const prefersReduced =
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    if (prefersReduced || durationMs <= 0) {
      setDisplay(numericTarget);
      return undefined;
    }

    let frameId = 0;
    const startTime = performance.now();
    const tick = (now) => {
      const progress = Math.min(1, (now - startTime) / durationMs);
      const eased = 1 - (1 - progress) ** 3;
      setDisplay(Math.round(numericTarget * eased));
      if (progress < 1) {
        frameId = window.requestAnimationFrame(tick);
      }
    };
    frameId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(frameId);
  }, [numericTarget, durationMs]);

  return display;
}
