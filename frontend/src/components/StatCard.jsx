import { useRef, useState } from "react";
import { Link } from "react-router-dom";
import { motion, useMotionValue, useSpring, useTransform } from "framer-motion";
import { ArrowUpRight } from "lucide-react";
import { useCountUp } from "../hooks/useCountUp";

const ICON_TONES = {
  navy: "bg-navy-50 text-navy-900 ring-navy-100",
  teal: "bg-teal-50 text-teal-700 ring-teal-100",
  success: "bg-emerald-50 text-emerald-700 ring-emerald-200",
  danger: "bg-rose-50 text-rose-700 ring-rose-200",
  warning: "bg-amber-50 text-amber-700 ring-amber-200",
  indigo: "bg-indigo-50 text-indigo-700 ring-indigo-200",
};

const GLOW_COLORS = {
  navy: "rgba(30, 58, 138, 0.14)",
  teal: "rgba(13, 148, 136, 0.18)",
  success: "rgba(16, 185, 129, 0.18)",
  danger: "rgba(225, 29, 72, 0.16)",
  warning: "rgba(217, 119, 6, 0.18)",
  indigo: "rgba(79, 70, 229, 0.16)",
};

/**
 * 3D interactive tilt KPI stat card with soft radial glow spotlight and count-up integers.
 * Pass `exactValue` for decimal money strings so money is never cast to float.
 */
export function StatCard({
  label,
  value = 0,
  exactValue = null,
  subtitle = null,
  icon: Icon = null,
  tone = "navy",
  to = null,
  index = 0,
}) {
  const animated = useCountUp(exactValue === null ? value : 0, 360);
  const displayValue = exactValue !== null ? exactValue : animated;
  const cardRef = useRef(null);
  const [spotlight, setSpotlight] = useState({ x: 50, y: 50, active: false });
  const [canTilt] = useState(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return false;
    return (
      !window.matchMedia("(pointer: coarse)").matches &&
      !window.matchMedia("(prefers-reduced-motion: reduce)").matches
    );
  });

  const mx = useMotionValue(0);
  const my = useMotionValue(0);
  const sx = useSpring(mx, { stiffness: 260, damping: 24 });
  const sy = useSpring(my, { stiffness: 260, damping: 24 });
  const rotateX = useTransform(sy, [-0.5, 0.5], [6, -6]);
  const rotateY = useTransform(sx, [-0.5, 0.5], [-6, 6]);

  const handleMouseMove = (e) => {
    if (!canTilt) return;
    const el = cardRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const px = (e.clientX - rect.left) / rect.width;
    const py = (e.clientY - rect.top) / rect.height;
    mx.set(px - 0.5);
    my.set(py - 0.5);
    setSpotlight({ x: px * 100, y: py * 100, active: true });
  };

  const handleMouseLeave = () => {
    mx.set(0);
    my.set(0);
    setSpotlight((prev) => ({ ...prev, active: false }));
  };

  const glowColor = GLOW_COLORS[tone] || GLOW_COLORS.teal;

  const content = (
    <>
      {/* Subtle mouse-following glow spotlight */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 rounded-[var(--radius-card)] transition-opacity duration-300"
        style={{
          opacity: spotlight.active ? 1 : 0,
          background: `radial-gradient(240px circle at ${spotlight.x}% ${spotlight.y}%, ${glowColor}, transparent 70%)`,
        }}
      />

      <div className="relative z-10 flex h-full flex-col justify-between gap-4">
        <div className="flex items-start justify-between gap-3">
          <p className="text-xs font-semibold uppercase tracking-wide text-ink-subtle">
            {label}
          </p>
          {Icon ? (
            <span
              aria-hidden="true"
              className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ring-1 ring-inset transition-transform duration-200 group-hover:scale-110 ${
                ICON_TONES[tone] || ICON_TONES.navy
              }`}
            >
              <Icon className="h-4 w-4" />
            </span>
          ) : null}
        </div>

        <div className="flex items-end justify-between gap-2">
          <div>
            <p className="font-mono-tabular text-2xl font-bold tracking-tight text-ink sm:text-3xl">
              {displayValue}
            </p>
            {subtitle ? <p className="mt-1 text-xs text-ink-subtle">{subtitle}</p> : null}
          </div>
          {to ? (
            <ArrowUpRight
              className="h-4 w-4 shrink-0 text-slate-300 transition-all duration-200 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-teal-600"
              aria-hidden="true"
            />
          ) : null}
        </div>
      </div>
    </>
  );

  const wrapperClass =
    "group relative block h-full overflow-hidden rounded-[var(--radius-card)] border border-border-subtle bg-surface p-5 shadow-[var(--shadow-card)] transition-[box-shadow,border-color] duration-250 hover:border-teal-300/80 hover:shadow-[var(--shadow-card-hover)]";

  return (
    <motion.div
      ref={cardRef}
      onMouseMove={handleMouseMove}
      onMouseLeave={handleMouseLeave}
      initial={{ opacity: 0, y: 12, scale: 0.95, rotateX: 8 }}
      animate={{ opacity: 1, y: 0, scale: 1, rotateX: 0 }}
      transition={{
        duration: 0.3,
        delay: Math.min(index * 0.045, 0.24),
        ease: [0.22, 1, 0.36, 1],
      }}
      style={
        canTilt
          ? {
              rotateX,
              rotateY,
              transformPerspective: 900,
            }
          : undefined
      }
      className="h-full will-change-transform"
    >
      {to ? (
        <Link to={to} className={wrapperClass}>
          {content}
        </Link>
      ) : (
        <div className={wrapperClass}>{content}</div>
      )}
    </motion.div>
  );
}
