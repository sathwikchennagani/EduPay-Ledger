const TONES = {
  neutral: "bg-slate-100 text-slate-700 ring-slate-200",
  navy: "bg-navy-50 text-navy-900 ring-navy-100",
  teal: "bg-teal-50 text-teal-700 ring-teal-100",
  success: "bg-emerald-50 text-emerald-700 ring-emerald-200",
  warning: "bg-amber-50 text-amber-800 ring-amber-200",
  danger: "bg-rose-50 text-rose-700 ring-rose-200",
  critical: "bg-rose-100 text-rose-800 ring-rose-300",
  info: "bg-sky-50 text-sky-700 ring-sky-200",
  indigo: "bg-indigo-50 text-indigo-700 ring-indigo-200",
};

const DOT_COLORS = {
  neutral: "bg-slate-400",
  navy: "bg-navy-900",
  teal: "bg-teal-600",
  success: "bg-emerald-500",
  warning: "bg-amber-500",
  danger: "bg-rose-500",
  critical: "bg-rose-700",
  info: "bg-sky-500",
  indigo: "bg-indigo-500",
};

export function Badge({
  tone = "neutral",
  dot = false,
  className = "",
  children,
}) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset ${
        TONES[tone] || TONES.neutral
      } ${className}`}
    >
      {dot ? (
        <span
          aria-hidden="true"
          className={`h-1.5 w-1.5 rounded-full ${DOT_COLORS[tone] || DOT_COLORS.neutral}`}
        />
      ) : null}
      {children}
    </span>
  );
}
