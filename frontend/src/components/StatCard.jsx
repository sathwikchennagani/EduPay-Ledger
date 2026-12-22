import { useRef, useState } from "react";
import { Link } from "react-router-dom";
import { motion, useMotionValue, useSpring, useTransform } from "framer-motion";
import { Line, LineChart, ResponsiveContainer } from "recharts";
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

const SPARK_COLORS = {
  navy: "#3b82f6",
  teal: "#14b8a6",
  success: "#10b981",
  danger: "#f43f5e",
  warning: "#f59e0b",
  indigo: "#818cf8",
};

const GLOW_COLORS = {
  navy: "rgba(59, 130, 246, 0.14)",
  teal: "rgba(20, 184, 166, 0.16)",
  success: "rgba(16, 185, 129, 0.16)",
  danger: "rgba(244, 63, 94, 0.16)",
  warning: "rgba(245, 158, 11, 0.16)",
  indigo: "rgba(129, 140, 248, 0.16)",
};

/**
 * 3D interactive tilt KPI stat card with soft radial highlight, count-up integers,
 * and optional real-data sparkline trend line.
 * Tilt is automatically disabled on touch devices and when prefers-reduced-motion is set.
 */
export function StatCard({
  label,
  value = 0,
  exactValue = null,
  suffix = "",
  subtitle = null,
  icon: Icon = null,
  tone = "navy",
  sparkline = null,
  to = null,
  index = 0,
}) {
  const animated = useCountUp(exactValue === null ? value : 0, 420);
  const displayValue = exactValue !== null ? exactValue : `${animated}${suffix}`;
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
  const sparkColor = SPARK_COLORS[tone] || SPARK_COLORS.teal;
  const hasSpark = Array.isArray(sparkline) && sparkline.length > 1;

  const content = (
    <>
      {canTilt ? (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 rounded-[var(--radius-card)] transition-opacity duration-300"
          style={{
            opacity: spotlight.active ? 1 : 0,
            background: `radial-gradient(220px circle at ${spotlight.x}% ${spotlight.y}%, ${glowColor}, transparent 72%)`,
          }}
        />
      ) : null}

      <div className="relative z-10 flex h-full flex-col justify-between gap-3">
        <div className="flex items-start justify-between gap-3">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-ink-subtle">
            {label}
          </p>
          {Icon ? (
            <span
              aria-hidden="true"
              className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ring-1 ring-inset transition-transform duration-200 group-hover:scale-105 ${
                ICON_TONES[tone] || ICON_TONES.navy
              }`}
            >
              <Icon className="h-4 w-4" />
            </span>
          ) : null}
        </div>

        <div className="flex items-end justify-between gap-3">
          <div className="min-w-0">
            <p className="truncate font-mono-tabular text-2xl font-bold tracking-tight text-ink sm:text-[26px]">
              {displayValue}
            </p>
            {subtitle ? <p className="mt-0.5 text-[11px] text-ink-subtle">{subtitle}</p> : null}
          </div>

          {hasSpark ? (
            <div className="h-10 w-20 shrink-0" aria-hidden="true">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={sparkline}>
                  <Line
                    type="monotone"
                    dataKey="v"
                    stroke={sparkColor}
                    strokeWidth={2}
                    dot={false}
                    isAnimationActive={canTilt}
                    animationDuration={500}
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>
          ) : to ? (
            <ArrowUpRight
              className="h-4 w-4 shrink-0 text-ink-subtle transition-transform duration-200 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-teal-500"
              aria-hidden="true"
            />
          ) : null}
        </div>
      </div>
    </>
  );

  const wrapperClass =
    "group relative block h-full overflow-hidden rounded-[var(--radius-card)] border border-border-subtle bg-surface p-5 shadow-[var(--shadow-card)] transition-[box-shadow,border-color,transform] duration-200 hover:border-teal-400/70 hover:shadow-[var(--shadow-card-hover)]";

  return (
    <motion.div
      ref={cardRef}
      onMouseMove={handleMouseMove}
      onMouseLeave={handleMouseLeave}
      initial={{ opacity: 0, y: 12, scale: 0.97 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      transition={{
        duration: 0.28,
        delay: Math.min(index * 0.04, 0.24),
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
