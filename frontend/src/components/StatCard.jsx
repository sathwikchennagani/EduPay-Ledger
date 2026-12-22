import { Link } from "react-router-dom";
import { motion } from "framer-motion";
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

/**
 * Reusable KPI stat card with optional count-up animation for integers.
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

  const content = (
    <div className="flex h-full flex-col justify-between gap-4">
      <div className="flex items-start justify-between gap-3">
        <p className="text-xs font-semibold uppercase tracking-wide text-ink-subtle">
          {label}
        </p>
        {Icon ? (
          <span
            aria-hidden="true"
            className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ring-1 ring-inset ${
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
            className="h-4 w-4 shrink-0 text-slate-300 transition-colors group-hover:text-teal-600"
            aria-hidden="true"
          />
        ) : null}
      </div>
    </div>
  );

  const wrapperClass =
    "group block h-full rounded-[var(--radius-card)] border border-border-subtle bg-surface p-5 shadow-[var(--shadow-card)] card-lift hover:border-teal-300";

  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{
        duration: 0.24,
        delay: Math.min(index * 0.04, 0.2),
        ease: [0.22, 1, 0.36, 1],
      }}
      className="h-full"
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
