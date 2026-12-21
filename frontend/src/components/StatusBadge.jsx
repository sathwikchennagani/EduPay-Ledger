const STYLES = {
  COMMITTED: "bg-emerald-50 text-emerald-700 ring-emerald-200",
  REJECTED: "bg-rose-50 text-rose-700 ring-rose-200",
  RECEIVED: "bg-amber-50 text-amber-700 ring-amber-200",
  VALIDATED: "bg-sky-50 text-sky-700 ring-sky-200",
  PROCESSING: "bg-indigo-50 text-indigo-700 ring-indigo-200",
  REPLAY: "bg-blue-50 text-blue-700 ring-blue-200",
  PAYLOAD_CONFLICT: "bg-rose-50 text-rose-700 ring-rose-200",
  OPEN: "bg-amber-50 text-amber-700 ring-amber-200",
  REVIEWED: "bg-emerald-50 text-emerald-700 ring-emerald-200",
  DISMISSED: "bg-slate-100 text-slate-600 ring-slate-200",
  HIGH: "bg-rose-50 text-rose-700 ring-rose-200",
  CRITICAL: "bg-rose-100 text-rose-800 ring-rose-300",
  MEDIUM: "bg-amber-50 text-amber-700 ring-amber-200",
  LOW: "bg-slate-100 text-slate-600 ring-slate-200",
  ADMIN: "bg-blue-50 text-blue-700 ring-blue-200",
  USER: "bg-teal-50 text-teal-800 ring-teal-200",
  ACTIVE: "bg-emerald-50 text-emerald-700 ring-emerald-200",
  INACTIVE: "bg-slate-100 text-slate-500 ring-slate-200",
};

const DISPLAY_LABELS = {
  USER: "Student",
  ADMIN: "Admin",
};

export function StatusBadge({ value }) {
  const key = String(value || "").toUpperCase();
  const cls = STYLES[key] || "bg-slate-100 text-slate-700 ring-slate-200";
  const label = DISPLAY_LABELS[key] || key || "—";
  return (
    <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset ${cls}`}>
      {label}
    </span>
  );
}
